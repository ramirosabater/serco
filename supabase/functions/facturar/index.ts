// Función "facturar": emite en ARCA la factura electrónica de una liquidación (o la nota de crédito que la anula)
// y la registra con su CAE. También prueba la conexión con ARCA.
//   { "accion": "probar" }                         → ticket de acceso y últimos números autorizados
//   { "accion": "emitir", "liquidacion_id": 12 }   → factura A o B (C si Serco fuera monotributista)
//   { "accion": "nota_credito", "factura_id": 34 } → nota de crédito por el total; la liquidación queda anulada
// Solo administradores y operadores con el módulo de administración.
import { admin, cors, json, quienLlama } from '../_compartido/comun.ts'
import { CBTE, COND_RECEPTOR, consultar, ErrorArca, NOMBRE_CBTE, solicitarCae, ticket, ultimoAutorizado, type Ambiente, type Comprobante } from '../_compartido/arca.ts'

const hoyAR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())
const sumarDias = (f: string, d: number) => { const x = new Date(f + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10) }
const soloDigitos = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')
const f10 = (s: string | null) => (s && /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s)

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const quien = await quienLlama(req)
  if (!quien || quien.tipo !== 'usuario') return json({ error: 'No autorizado' }, 401)
  const db = admin()
  const { data: perfil } = await db.from('perfiles').select('rol, modulos').eq('id', quien.id).maybeSingle()
  const puede = perfil && (perfil.rol === 'admin' || (perfil.rol === 'operador' && (perfil.modulos ?? []).includes('administracion')))
  if (!puede) return json({ error: 'Tu usuario no puede facturar (hace falta rol de operador con el módulo de administración, o administrador).' }, 403)

  const body = await req.json().catch(() => ({})) as { accion?: string; liquidacion_id?: number; factura_id?: number }
  const { data: prm } = await db.from('parametros').select('clave, valor').like('clave', 'fact_%')
  const P = Object.fromEntries((prm ?? []).map((p) => [p.clave, String(p.valor ?? '').trim()]))
  const amb = (P.fact_ambiente === 'produccion' ? 'produccion' : 'homologacion') as Ambiente
  const cuit = soloDigitos(P.fact_cuit), ptoVta = Number(P.fact_punto_venta)
  const emisorMono = P.fact_condicion_iva === 'MT'
  const faltan = [!/^\d{11}$/.test(cuit) && 'el CUIT de Serco', !(ptoVta > 0) && 'el punto de venta'].filter(Boolean)
  if (faltan.length) return json({ error: `Falta cargar ${faltan.join(' y ')} en Configuración → Parámetros (Facturación).` }, 400)

  try {
    const t = await ticket(db, amb)

    if (body.accion === 'probar') {
      const tipos = emisorMono ? [CBTE.FC] : [CBTE.FA, CBTE.FB]
      const ult = await Promise.all(tipos.map((tp) => ultimoAutorizado(amb, t, cuit, ptoVta, tp)))
      return json({ ok: true, ambiente: amb, mensaje: `Conexión con ARCA (${amb}) correcta. Punto de venta ${ptoVta}: ` +
        tipos.map((tp, i) => `${NOMBRE_CBTE[tp]} último Nº ${ult[i]}`).join(' · ') })
    }

    if (body.accion === 'emitir') {
      // Se toma la liquidación (pasa a "emitiendo") para que nadie la facture dos veces al mismo tiempo
      const { data: liq } = await db.from('adm_liquidaciones').update({ estado: 'emitiendo' }).eq('id', Number(body.liquidacion_id)).eq('estado', 'borrador').select('*').maybeSingle()
      if (!liq) return json({ error: 'Esa liquidación no está en borrador (ya se facturó, se está facturando o está anulada).' }, 409)
      const liberar = () => db.from('adm_liquidaciones').update({ estado: 'borrador' }).eq('id', liq.id).eq('estado', 'emitiendo')
      try {
        if (!(Number(liq.total) > 0)) throw new ErrorArca('La liquidación tiene total $ 0: no hay nada que facturar.')
        const { data: g } = await db.from('generadores').select('nombre, cuit, condicion_iva, direccion, ciudad, provincia').eq('id', liq.generador_id).single()
        if (!g) throw new ErrorArca('No se encontró el cliente de la liquidación.')
        const cond = g.condicion_iva ?? 'RI'
        const doc = soloDigitos(g.cuit)
        if (cond !== 'CF' && !/^\d{11}$/.test(doc)) throw new ErrorArca(`El cliente ${g.nombre} no tiene un CUIT válido cargado (Altas → Generadores).`)
        const tipo = emisorMono ? CBTE.FC : cond === 'RI' || cond === 'MT' ? CBTE.FA : CBTE.FB
        const fecha = hoyAR()
        const c: Comprobante = {
          tipo, ptoVta, numero: 0, fecha, docTipo: doc.length === 11 ? 80 : 99, docNro: doc.length === 11 ? doc : '0', condReceptor: COND_RECEPTOR[cond] ?? 1,
          neto: Number(liq.neto), iva: Number(liq.iva), total: Number(liq.total), alicuota: Number(liq.alicuota_iva),
          servDesde: liq.desde, servHasta: liq.hasta, vtoPago: sumarDias(fecha, Number(P.fact_dias_vencimiento) || 30),
        }
        const r = await emitir(db, amb, t, cuit, c)
        const fila = {
          liquidacion_id: liq.id, generador_id: liq.generador_id, tipo_cbte: tipo, punto_venta: ptoVta, numero: c.numero, fecha, serv_desde: liq.desde, serv_hasta: liq.hasta,
          vencimiento_pago: c.vtoPago, cliente_nombre: g.nombre, cliente_cuit: doc || null, cliente_condicion: cond, doc_tipo: c.docTipo,
          cliente_domicilio: [g.direccion, g.ciudad, g.provincia].filter(Boolean).join(', ') || null,
          neto: c.neto, alicuota_iva: c.alicuota, iva: c.iva, total: c.total, cae: r.cae, cae_vto: f10(r.caeVto), ambiente: amb,
          estado: r.aprobado ? 'autorizada' : 'rechazada', observaciones: r.mensajes, respuesta: { xml: r.xml?.slice(0, 20000) ?? null }, creado_por: quien.id,
        }
        const { data: fac, error } = await db.from('adm_facturas').insert(fila).select('id').single()
        if (error) throw new Error(`ARCA autorizó el comprobante ${c.numero} (CAE ${r.cae}) pero no se pudo guardar: ${error.message}. Anotá esos datos.`)
        if (!r.aprobado) { await liberar(); return json({ error: `ARCA rechazó la factura: ${r.mensajes ?? 'sin detalle'}` }, 400) }
        await db.from('adm_liquidaciones').update({ estado: 'facturada' }).eq('id', liq.id)
        return json({ ok: true, factura_id: fac.id, mensaje: `${NOMBRE_CBTE[tipo]} ${String(ptoVta).padStart(5, '0')}-${String(c.numero).padStart(8, '0')} autorizada. CAE ${r.cae}${r.mensajes ? ` · Observaciones: ${r.mensajes}` : ''}` })
      } catch (e) { await liberar(); throw e }
    }

    if (body.accion === 'nota_credito') {
      const { data: f } = await db.from('adm_facturas').select('*').eq('id', Number(body.factura_id)).eq('estado', 'autorizada').maybeSingle()
      if (!f || ![CBTE.FA, CBTE.FB, CBTE.FC].includes(f.tipo_cbte)) return json({ error: 'No es una factura autorizada.' }, 400)
      if (f.ambiente !== amb) return json({ error: `Esa factura es del ambiente de ${f.ambiente} y ahora está configurado ${amb}.` }, 400)
      const { data: ya } = await db.from('adm_facturas').select('id').eq('factura_asociada_id', f.id).eq('estado', 'autorizada').maybeSingle()
      if (ya) return json({ error: 'Esa factura ya tiene una nota de crédito.' }, 409)
      const tipo = f.tipo_cbte + 2, fecha = hoyAR()
      const c: Comprobante = {
        tipo, ptoVta: f.punto_venta, numero: 0, fecha, docTipo: f.doc_tipo, docNro: f.cliente_cuit ?? '0', condReceptor: COND_RECEPTOR[f.cliente_condicion ?? 'RI'] ?? 1,
        neto: Number(f.neto), iva: Number(f.iva), total: Number(f.total), alicuota: Number(f.alicuota_iva),
        servDesde: f.serv_desde, servHasta: f.serv_hasta, vtoPago: fecha,
        asociado: { tipo: f.tipo_cbte, ptoVta: f.punto_venta, numero: f.numero, cuit, fecha: f.fecha },
      }
      const r = await emitir(db, amb, t, cuit, c)
      const { data: nc, error } = await db.from('adm_facturas').insert({
        liquidacion_id: f.liquidacion_id, generador_id: f.generador_id, tipo_cbte: tipo, punto_venta: f.punto_venta, numero: c.numero, fecha,
        serv_desde: f.serv_desde, serv_hasta: f.serv_hasta, vencimiento_pago: fecha, cliente_nombre: f.cliente_nombre, cliente_cuit: f.cliente_cuit,
        cliente_condicion: f.cliente_condicion, cliente_domicilio: f.cliente_domicilio, doc_tipo: f.doc_tipo, factura_asociada_id: f.id,
        neto: f.neto, alicuota_iva: f.alicuota_iva, iva: f.iva, total: f.total, cae: r.cae, cae_vto: f10(r.caeVto), ambiente: amb,
        estado: r.aprobado ? 'autorizada' : 'rechazada', observaciones: r.mensajes, respuesta: { xml: r.xml?.slice(0, 20000) ?? null }, creado_por: quien.id,
      }).select('id').single()
      if (error) throw new Error(`ARCA autorizó la nota de crédito ${c.numero} (CAE ${r.cae}) pero no se pudo guardar: ${error.message}. Anotá esos datos.`)
      if (!r.aprobado) return json({ error: `ARCA rechazó la nota de crédito: ${r.mensajes ?? 'sin detalle'}` }, 400)
      // La liquidación queda anulada: sus manifiestos se pueden volver a liquidar
      if (f.liquidacion_id) await db.from('adm_liquidaciones').update({ estado: 'anulada' }).eq('id', f.liquidacion_id)
      return json({ ok: true, factura_id: nc.id, mensaje: `${NOMBRE_CBTE[tipo]} ${String(c.ptoVta).padStart(5, '0')}-${String(c.numero).padStart(8, '0')} autorizada. CAE ${r.cae}. Los manifiestos de esa liquidación quedaron libres para volver a liquidar.` })
    }

    return json({ error: 'Acción desconocida.' }, 400)
  } catch (e) {
    const m = (e as Error).message ?? String(e)
    return json({ error: e instanceof ErrorArca ? m : `No se pudo hablar con ARCA: ${m}` }, e instanceof ErrorArca ? 400 : 502)
  }
})

/** Pide el próximo número y el CAE. Si se corta la respuesta, consulta en ARCA si el comprobante quedó autorizado. */
async function emitir(_db: unknown, amb: Ambiente, t: { token: string; sign: string }, cuit: string, c: Comprobante) {
  for (let intento = 0; intento < 2; intento++) {
    c.numero = (await ultimoAutorizado(amb, t, cuit, c.ptoVta, c.tipo)) + 1
    let r
    try {
      r = await solicitarCae(amb, t, cuit, c)
    } catch (e) {
      const q = await consultar(amb, t, cuit, c.ptoVta, c.tipo, c.numero).catch(() => null)
      if (q && Math.abs(q.total - c.total) < 0.01 && q.docNro === c.docNro) return { aprobado: true, cae: q.cae, caeVto: q.caeVto, mensajes: 'Recuperado después de un corte con ARCA', xml: null }
      throw e
    }
    // 10016: el número no es el siguiente (otra factura salió en el medio): se reintenta una vez
    if (!r.aprobado && /\b10016\b/.test(r.mensajes ?? '') && intento === 0) continue
    return r
  }
  throw new ErrorArca('ARCA rechazó el número de comprobante dos veces seguidas. Volvé a intentar en un momento.')
}
