import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { invocar, supabase } from '../../lib/supabase'
import { avisarCambio, Aviso, cant, CBTE, CONDICION_IVA, cuitF, EST_LIQ, fd, nroCbte, nu, Pill, pesos, textoError } from './comun'

interface Liq { id: number; generador_id: number; cliente: string; cliente_cuit: string | null; cliente_condicion: string | null; desde: string; hasta: string; estado: string
  neto: number; alicuota_iva: number; iva: number; total: number; notas: string | null; manifiestos: number; factura_id: number | null; tipo_cbte: number | null
  punto_venta: number | null; factura_numero: number | null; cae: string | null; ambiente: string | null }
interface Item { id: number; orden: number; concepto: string; descripcion: string; cantidad: number; unidad: string | null; precio_unitario: number | null; importe: number }
interface Fact { id: number; tipo_cbte: number; punto_venta: number; numero: number; fecha: string; total: number; cae: string | null; estado: string; observaciones: string | null; ambiente: string; factura_asociada_id: number | null }

// Una liquidación: los renglones (editables mientras está en borrador), los manifiestos que incluye
// y el botón para emitir la factura electrónica en ARCA.
export default function AdmLiquidacion() {
  const { id } = useParams()
  const lid = Number(id)
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const [l, setL] = useState<Liq | null | undefined>(undefined)
  const [items, setItems] = useState<Item[]>([])
  const [mans, setMans] = useState<{ manifiesto_id: number; manifiestos: { numero: string; fecha: string } | null }[]>([])
  const [facturas, setFacturas] = useState<Fact[]>([])
  const [ambiente, setAmbiente] = useState('homologacion')
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})
  const [emitiendo, setEmitiendo] = useState(false)
  const [nuevo, setNuevo] = useState({ descripcion: '', cantidad: '1', precio: '' })

  const cargar = () => {
    supabase.from('adm_liquidaciones_vista').select('*').eq('id', lid).maybeSingle().then(({ data }) => setL(data as Liq | null))
    supabase.from('adm_liquidacion_items').select('*').eq('liquidacion_id', lid).order('orden').order('id').then(({ data }) => setItems((data ?? []) as Item[]))
    supabase.from('adm_liquidacion_manifiestos').select('manifiesto_id, manifiestos(numero, fecha)').eq('liquidacion_id', lid).then(({ data }) => setMans((data ?? []) as unknown as typeof mans))
    supabase.from('adm_facturas').select('id, tipo_cbte, punto_venta, numero, fecha, total, cae, estado, observaciones, ambiente, factura_asociada_id').eq('liquidacion_id', lid).order('id').then(({ data }) => setFacturas((data ?? []) as Fact[]))
    supabase.from('parametros').select('valor').eq('clave', 'fact_ambiente').maybeSingle().then(({ data }) => setAmbiente(data?.valor ?? 'homologacion'))
  }
  useEffect(cargar, [lid]) // eslint-disable-line react-hooks/exhaustive-deps
  if (l === undefined) return <p className="cargando">Cargando…</p>
  if (l === null) return <p>No existe esa liquidación. <Link to="/administracion/facturacion">Volver</Link></p>
  const borrador = l.estado === 'borrador' && puedeEditar
  const tipo = l.cliente_condicion === 'EX' || l.cliente_condicion === 'CF' ? 'Factura B' : 'Factura A'

  async function cambiarItem(it: Item, k: 'cantidad' | 'precio_unitario', v: string) {
    const n = nu(v); if (n == null) return
    const c = k === 'cantidad' ? n : Number(it.cantidad), p = k === 'precio_unitario' ? n : Number(it.precio_unitario ?? 0)
    const { error } = await supabase.from('adm_liquidacion_items').update({ [k]: n, importe: Math.round(c * p * 100) / 100 }).eq('id', it.id)
    if (error) setMsg({ error: textoError(error.message) }); else cargar()
  }
  async function quitarItem(it: Item) {
    const { error } = await supabase.from('adm_liquidacion_items').delete().eq('id', it.id)
    if (error) setMsg({ error: textoError(error.message) }); else cargar()
  }
  async function agregarItem() {
    const c = nu(nuevo.cantidad) ?? 1, p = nu(nuevo.precio)
    if (!nuevo.descripcion.trim() || p == null) { setMsg({ error: 'Poné la descripción y el precio del renglón.' }); return }
    const { error } = await supabase.from('adm_liquidacion_items').insert({ liquidacion_id: lid, orden: 99, concepto: 'otro', descripcion: nuevo.descripcion.trim(), cantidad: c, unidad: 'u', precio_unitario: p, importe: Math.round(c * p * 100) / 100 })
    if (error) setMsg({ error: textoError(error.message) }); else { setNuevo({ descripcion: '', cantidad: '1', precio: '' }); cargar() }
  }
  async function emitir() {
    if (!window.confirm(`¿Emitir la ${tipo} a ${l!.cliente} por ${pesos(l!.total)} en ARCA${ambiente !== 'produccion' ? ' (ambiente de PRUEBAS, no vale)' : ''}?`)) return
    setEmitiendo(true); setMsg({})
    const { data, error } = await invocar<{ mensaje: string; factura_id: number }>('facturar', { accion: 'emitir', liquidacion_id: lid })
    setEmitiendo(false)
    if (error) setMsg({ error }); else { setMsg({ ok: data?.mensaje ?? 'Factura emitida.' }); avisarCambio() }
    cargar()
  }
  async function notaCredito(f: Fact) {
    if (!window.confirm(`¿Emitir una nota de crédito por el total de la ${CBTE[f.tipo_cbte]} ${nroCbte(f.punto_venta, f.numero)} (${pesos(f.total)})? La liquidación queda anulada y sus manifiestos se pueden volver a liquidar.`)) return
    setEmitiendo(true); setMsg({})
    const { data, error } = await invocar<{ mensaje: string }>('facturar', { accion: 'nota_credito', factura_id: f.id })
    setEmitiendo(false)
    if (error) setMsg({ error }); else { setMsg({ ok: data?.mensaje ?? 'Nota de crédito emitida.' }); avisarCambio() }
    cargar()
  }
  async function anular() {
    if (!window.confirm('¿Anular esta liquidación? Sus manifiestos quedan libres para volver a liquidarlos.')) return
    const { error } = await supabase.from('adm_liquidaciones').update({ estado: 'anulada' }).eq('id', lid)
    if (error) setMsg({ error: textoError(error.message) }); else { avisarCambio(); nav('/administracion/facturacion') }
  }

  const autorizadas = facturas.filter((f) => f.estado === 'autorizada')
  const factura = autorizadas.find((f) => [1, 6, 11].includes(f.tipo_cbte))
  const tieneNC = factura && autorizadas.some((f) => f.factura_asociada_id === factura.id)
  return (
    <>
      <p className="small"><Link to="/administracion/facturacion">← Facturación</Link></p>
      <h1>Liquidación Nº {l.id} <Pill e={l.estado} mapa={EST_LIQ} /></h1>
      <p className="sub">{l.cliente} · {CONDICION_IVA[l.cliente_condicion ?? 'RI']} · CUIT {cuitF(l.cliente_cuit)} · del {fd(l.desde)} al {fd(l.hasta)} · {l.manifiestos} retiros</p>
      <Aviso {...msg} />

      <section className="card mt tw">
        <table className="compacta">
          <thead><tr><th>Concepto</th><th className="n" style={{ width: 150 }}>Cantidad</th><th className="n" style={{ width: 160 }}>Precio unitario</th><th className="n">Importe</th><th></th></tr></thead>
          <tbody>{items.map((it) => (
            <tr key={it.id}><td>{it.descripcion}</td>
              <td className="n">{borrador ? <input defaultValue={String(it.cantidad)} inputMode="decimal" style={{ width: 110, textAlign: 'right' }} onBlur={(e) => e.target.value !== String(it.cantidad) && cambiarItem(it, 'cantidad', e.target.value)} aria-label="Cantidad" />
                : <>{cant(it.cantidad)} {it.unidad === 'KGS' ? 'kg' : it.unidad === 'LTS' ? 'l' : it.unidad}</>}</td>
              <td className="n">{borrador ? <input defaultValue={String(it.precio_unitario ?? '')} inputMode="decimal" style={{ width: 120, textAlign: 'right' }} onBlur={(e) => e.target.value !== String(it.precio_unitario ?? '') && cambiarItem(it, 'precio_unitario', e.target.value)} aria-label="Precio unitario" />
                : pesos(it.precio_unitario)}</td>
              <td className="n">{pesos(it.importe)}</td>
              <td className="n">{borrador && <button className="link small" onClick={() => quitarItem(it)}>Quitar</button>}</td></tr>))}
            {borrador && <tr><td><input placeholder="Otro concepto (flete extra, análisis…)" value={nuevo.descripcion} onChange={(e) => setNuevo({ ...nuevo, descripcion: e.target.value })} /></td>
              <td className="n"><input style={{ width: 110 }} inputMode="decimal" value={nuevo.cantidad} onChange={(e) => setNuevo({ ...nuevo, cantidad: e.target.value })} aria-label="Cantidad" /></td>
              <td className="n"><input style={{ width: 120 }} inputMode="decimal" placeholder="Precio" value={nuevo.precio} onChange={(e) => setNuevo({ ...nuevo, precio: e.target.value })} aria-label="Precio" /></td>
              <td></td><td><button className="small" onClick={agregarItem}>Agregar</button></td></tr>}
          </tbody>
        </table>
        <table className="compacta totales mt"><tbody>
          <tr><td>Neto</td><td className="n">{pesos(l.neto)}</td></tr><tr><td>IVA {Number(l.alicuota_iva)} %</td><td className="n">{pesos(l.iva)}</td></tr>
          <tr><td><b>Total</b></td><td className="n"><b>{pesos(l.total)}</b></td></tr></tbody></table>
        {borrador && <div className="bar mt">
          <button className="pri" disabled={emitiendo || !(Number(l.total) > 0)} onClick={emitir}>{emitiendo ? 'Emitiendo en ARCA…' : `Emitir ${tipo} electrónica`}</button>
          {ambiente !== 'produccion' && <span className="ambiente-prueba">Ambiente de pruebas de ARCA: la factura no vale</span>}
          <button className="peligro" onClick={anular}>Anular la liquidación</button>
        </div>}
      </section>

      {facturas.length > 0 && <section className="card mt">
        <h2>Comprobantes</h2>
        <ul>{facturas.map((f) => (
          <li key={f.id}>{f.estado === 'autorizada'
            ? <><Link to={`/administracion/facturas/${f.id}/imprimir`}><b>{CBTE[f.tipo_cbte]} {nroCbte(f.punto_venta, f.numero)}</b></Link> · {fd(f.fecha)} · {pesos(f.total)} · CAE {f.cae}{f.ambiente !== 'produccion' && <> <span className="pill haz">Prueba</span></>}</>
            : <><span className="pill bad">Rechazada por ARCA</span> {fd(f.fecha)} · {f.observaciones}</>}</li>))}</ul>
        {factura && !tieneNC && puedeEditar && <button className="peligro" disabled={emitiendo} onClick={() => notaCredito(factura)}>Anular con nota de crédito</button>}
      </section>}

      <section className="card mt">
        <h2>Manifiestos incluidos</h2>
        <p className="small">{mans.map((m) => <span key={m.manifiesto_id}><Link to={`/manifiestos/${m.manifiesto_id}`}>{m.manifiestos?.numero}</Link> ({fd(m.manifiestos?.fecha)}) · </span>)}</p>
      </section>
    </>
  )
}
