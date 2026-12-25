// Aviso de facturas vencidas a los clientes.
//  · Automático (tarea de lunes a viernes 9:30): solo con el parámetro cob_aviso_vencidas = "si" y la facturación
//    en producción; a cada cliente con algo vencido, y se repite cada cob_aviso_cada_dias mientras siga debiendo.
//    Después, un resumen a los mails de cob_mails_copia.
//  · A mano, desde la cuenta de un cliente: a ese cliente, en el momento (o a quien lo pide, como prueba).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { enviarMail, env, esc, fd, plantilla } from './comun.ts'

interface Fila { id: number; tipo_cbte: number; punto_venta: number; numero: number; fecha: string; vencimiento_pago: string | null; total: number; saldo: number; dias_vencida: number | null }
const CBTE: Record<number, string> = { 1: 'Factura A', 6: 'Factura B', 11: 'Factura C' }
const pesos = (n: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(Number(n))
const nro = (pv: number, n: number) => `${String(pv).padStart(5, '0')}-${String(n).padStart(8, '0')}`
const mails = (s: unknown) => String(s ?? '').split(/[;,\s]+/).filter((x) => x.includes('@'))

async function parametros(db: SupabaseClient) {
  const { data } = await db.from('parametros').select('clave, valor').or('clave.like.cob_%,clave.like.fact_%')
  return Object.fromEntries((data ?? []).map((x) => [x.clave, String(x.valor ?? '')]))
}

/** Arma y manda el aviso a un cliente. Devuelve qué pasó. */
async function avisarUno(db: SupabaseClient, gen: { id: number; nombre: string; email: string | null }, p: Record<string, string>,
  opc: { automatico: boolean; prueba?: string | null }): Promise<{ ok: boolean; motivo?: string; total?: number }> {
  const { data, error } = await db.from('adm_facturas_saldo').select('id, tipo_cbte, punto_venta, numero, fecha, vencimiento_pago, total, saldo, dias_vencida')
    .eq('generador_id', gen.id).eq('estado', 'vencida').order('vencimiento_pago')
  if (error) throw error
  const filas = (data ?? []) as Fila[]
  if (!filas.length) return { ok: false, motivo: 'no tiene facturas vencidas' }
  const para = opc.prueba ? [opc.prueba] : mails(gen.email)
  if (!para.length) return { ok: false, motivo: 'no tiene mail cargado' }
  const total = filas.reduce((a, f) => a + Number(f.saldo), 0)
  const td = 'padding:6px 8px;border-bottom:1px solid #DDE7DA'
  const { count: conPortal } = await db.from('perfil_generadores').select('perfil_id', { count: 'exact', head: true }).eq('generador_id', gen.id)
  const cuerpo = `${opc.prueba ? `<p style="background:#FFF4D6;padding:8px 10px;border-radius:8px"><b>Prueba:</b> así le llegaría a ${esc(gen.nombre)} (${esc(gen.email ?? 'sin mail')}).</p>` : ''}
    <p>Hola, ${esc(gen.nombre)}:</p>
    <p>Según nuestros registros, ${filas.length === 1 ? 'la siguiente factura está vencida' : `estas ${filas.length} facturas están vencidas`}:</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:14px;border-collapse:collapse;margin:8px 0 12px">
    <tr style="color:#5F6F62;text-align:left"><th style="padding:6px 8px">Comprobante</th><th style="padding:6px 8px">Fecha</th><th style="padding:6px 8px">Venció</th><th style="padding:6px 8px;text-align:right">Saldo</th></tr>
    ${filas.map((f) => `<tr><td style="${td}"><b>${CBTE[f.tipo_cbte] ?? 'Factura'} ${nro(f.punto_venta, f.numero)}</b></td><td style="${td}">${fd(f.fecha)}</td><td style="${td}">${fd(f.vencimiento_pago)}</td><td style="${td};text-align:right">${pesos(f.saldo)}</td></tr>`).join('')}
    <tr><td style="${td}" colspan="3"><b>Total vencido</b></td><td style="${td};text-align:right"><b>${pesos(total)}</b></td></tr></table>
    ${p.cob_datos_pago ? `<p><b>Datos para el pago</b><br>${esc(p.cob_datos_pago).replace(/\n/g, '<br>')}</p>` : ''}
    <p>Si ya lo pagó, le pedimos que nos mande el comprobante (y los certificados de retención, si corresponden) respondiendo a este mail${mails(p.cob_mails_copia)[0] ? ` o a ${esc(mails(p.cob_mails_copia)[0])}` : ''}.</p>
    ${conPortal ? `<p><a href="${env('APP_URL', 'https://sercosa.netlify.app')}/portal/cuenta" style="display:inline-block;background:#0B8A22;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px;font-weight:bold">Ver mi cuenta en el portal</a></p>` : ''}
    <p>Muchas gracias.<br>${esc(p.fact_razon_social || 'Serco Ambiental S.A.')}</p>`
  const asunto = `${opc.prueba ? '[Prueba] ' : ''}Facturas vencidas · ${p.fact_razon_social || 'Serco Ambiental'}`
  const ok = await enviarMail(db, opc.prueba ? 'cobranzas_prueba' : 'cobranzas', para, asunto, plantilla('Facturas vencidas', cuerpo))
  if (!opc.prueba) await db.from('adm_avisos_cobranza').insert({ generador_id: gen.id, email: para.join(', '), total, automatico: opc.automatico, ok,
    facturas: filas.map((f) => ({ id: f.id, comprobante: `${CBTE[f.tipo_cbte]} ${nro(f.punto_venta, f.numero)}`, saldo: f.saldo })) })
  return ok ? { ok, total } : { ok, motivo: 'falló el envío (ver avisos_log)' }
}

/** A mano: a un cliente. Con `prueba`, el mail va a esa dirección y no queda registrado como aviso. */
export async function avisarCliente(db: SupabaseClient, generadorId: number, prueba: string | null) {
  const { data: g } = await db.from('generadores').select('id, nombre, email').eq('id', generadorId).maybeSingle()
  if (!g) return { error: 'No existe el cliente.' }
  const p = await parametros(db)
  // Las facturas de homologación son pruebas de ARCA: a un cliente de verdad no se le avisa nada
  if (!prueba && p.fact_ambiente !== 'produccion') return { error: 'La facturación está en homologación: solo se puede mandar la prueba a tu mail.' }
  const r = await avisarUno(db, g, p, { automatico: false, prueba })
  return r.ok ? { cobranzas: prueba ? `prueba enviada a ${prueba}` : `aviso enviado a ${g.email}` } : { error: `No se mandó: ${r.motivo}.` }
}

/** La tarea de todos los días hábiles */
export async function avisarCobranzas(db: SupabaseClient) {
  const p = await parametros(db)
  if ((p.cob_aviso_vencidas ?? 'no').toLowerCase() !== 'si') return { cobranzas: 'apagado (parámetro cob_aviso_vencidas)' }
  if (p.fact_ambiente !== 'produccion') return { cobranzas: 'la facturación está en homologación: no se avisa' }
  const { data, error } = await db.from('adm_cobranza_por_avisar').select('generador_id, nombre, email, vencido').limit(500)
  if (error) throw error
  const hechos: string[] = [], sin: string[] = []
  for (const c of data ?? []) {
    const r = await avisarUno(db, { id: c.generador_id, nombre: c.nombre, email: c.email }, p, { automatico: true })
    if (r.ok) hechos.push(`${c.nombre}: ${pesos(r.total ?? c.vencido)}`); else sin.push(`${c.nombre}: ${r.motivo}`)
  }
  const copia = mails(p.cob_mails_copia)
  if (copia.length && (hechos.length || sin.length)) {
    const li = (l: string[]) => `<ul>${l.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
    await enviarMail(db, 'cobranzas_resumen', copia, `Avisos de facturas vencidas: ${hechos.length} enviados`, plantilla('Avisos de facturas vencidas',
      `${hechos.length ? `<p>Se avisó a:</p>${li(hechos)}` : ''}${sin.length ? `<p>No se pudo avisar a:</p>${li(sin)}` : ''}
       <p><a href="${env('APP_URL', 'https://sercosa.netlify.app')}/administracion/cobranzas">Ver las cobranzas en el sistema</a></p>`))
  }
  return { cobranzas: `${hechos.length} avisos, ${sin.length} sin mandar` }
}
