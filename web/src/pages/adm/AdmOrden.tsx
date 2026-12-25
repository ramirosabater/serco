import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { avisarCambio, Aviso, cant, cuitF, EST_OC, fd, hoyAR, nu, Pill, pesos, textoError, tx, useProveedores } from './comun'

interface Renglon { id?: number; descripcion: string; cantidad: string | number; unidad: string; precio_unitario: string | number; alicuota_iva: string | number; repuesto_id: number | null; recibido?: number }
interface OC { id: number; fecha: string; proveedor_id: number; solicitud_id: number | null; estado: string; condicion_pago: string | null; entrega: string | null; notas: string | null
  proveedor: string; neto: number; total: number }
interface Recepcion { id: number; fecha: string; remito: string | null; adm_recepcion_items: { cantidad: number; oc_item_id: number }[]; perfiles: { nombre: string } | null }

const vacio = (): Renglon => ({ descripcion: '', cantidad: '1', unidad: 'u', precio_unitario: '', alicuota_iva: '21', repuesto_id: null })

// Una orden de compra: se arma (desde una solicitud aprobada o directa), se imprime, se recibe (todo o en partes)
// y se le asocia la factura del proveedor.
export default function AdmOrden() {
  const { id } = useParams()
  const nueva = id === 'nueva'
  const [qs] = useSearchParams()
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const proveedores = useProveedores()
  const [oc, setOc] = useState<OC | null | undefined>(nueva ? null : undefined)
  const [f, setF] = useState({ proveedor_id: '', condicion_pago: '', entrega: '', notas: '', fecha: hoyAR() })
  const [items, setItems] = useState<Renglon[]>([vacio()])
  const [repuestos, setRepuestos] = useState<{ id: number; descripcion: string; unidad: string; costo: number | null }[]>([])
  const [recepciones, setRecepciones] = useState<Recepcion[]>([])
  const [facturas, setFacturas] = useState<{ id: number; tipo: string; punto_venta: number | null; numero: number | null; total: number; estado: string }[]>([])
  const [recibir, setRecibir] = useState<Record<number, string>>({})
  const [remito, setRemito] = useState('')
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})
  const solicitud = Number(qs.get('solicitud')) || null

  useEffect(() => { supabase.from('mant_repuestos').select('id, descripcion, unidad, costo').eq('activo', true).order('descripcion').then(({ data }) => setRepuestos(data ?? [])) }, [])
  // Nueva desde una solicitud: se copian sus renglones
  useEffect(() => {
    if (!nueva || !solicitud) return
    supabase.from('adm_solicitud_items').select('descripcion, cantidad, unidad, repuesto_id').eq('solicitud_id', solicitud).then(({ data }) => {
      if (data?.length) setItems(data.map((i) => ({ ...vacio(), descripcion: i.descripcion, cantidad: String(i.cantidad), unidad: i.unidad, repuesto_id: i.repuesto_id })))
    })
  }, [nueva, solicitud])

  const cargar = () => {
    if (nueva) return
    const n = Number(id)
    supabase.from('adm_ordenes_compra_vista').select('*').eq('id', n).maybeSingle().then(({ data }) => {
      setOc(data as OC | null)
      if (data) setF({ proveedor_id: String(data.proveedor_id), condicion_pago: data.condicion_pago ?? '', entrega: data.entrega ?? '', notas: data.notas ?? '', fecha: data.fecha })
    })
    supabase.from('adm_oc_items').select('*').eq('oc_id', n).order('id').then(({ data }) => setItems((data ?? []).map((i) => ({ ...i, cantidad: String(i.cantidad), precio_unitario: String(i.precio_unitario), alicuota_iva: String(i.alicuota_iva) }))))
    supabase.from('adm_recepciones').select('id, fecha, remito, adm_recepcion_items(cantidad, oc_item_id), perfiles(nombre)').eq('oc_id', n).order('fecha').then(({ data }) => setRecepciones((data ?? []) as unknown as Recepcion[]))
    supabase.from('adm_facturas_proveedor_saldo').select('id, tipo, punto_venta, numero, total, estado').eq('oc_id', n).then(({ data }) => setFacturas(data ?? []))
  }
  useEffect(cargar, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (oc === undefined) return <p className="cargando">Cargando…</p>
  if (!nueva && oc === null) return <p>No existe esa orden. <Link to="/administracion/ordenes">Volver</Link></p>
  const editable = puedeEditar && (nueva || oc!.estado === 'emitida')
  const setI = (i: number, k: keyof Renglon, v: string | number | null) => setItems(items.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
  const neto = items.reduce((s, i) => s + (nu(String(i.cantidad)) ?? 0) * (nu(String(i.precio_unitario)) ?? 0), 0)
  const iva = items.reduce((s, i) => s + (nu(String(i.cantidad)) ?? 0) * (nu(String(i.precio_unitario)) ?? 0) * (nu(String(i.alicuota_iva)) ?? 0) / 100, 0)
  const prov = proveedores.find((p) => p.id === Number(f.proveedor_id))

  async function guardar(e: FormEvent) {
    e.preventDefault(); setMsg({})
    const filas = items.filter((i) => i.descripcion.trim()).map((i) => ({ descripcion: i.descripcion.trim(), cantidad: nu(String(i.cantidad)) ?? 1, unidad: i.unidad || 'u',
      precio_unitario: nu(String(i.precio_unitario)) ?? 0, alicuota_iva: nu(String(i.alicuota_iva)) ?? 21, repuesto_id: i.repuesto_id }))
    if (!f.proveedor_id) { setMsg({ error: 'Elegí el proveedor.' }); return }
    if (!filas.length) { setMsg({ error: 'Cargá al menos un renglón.' }); return }
    const cab = { proveedor_id: Number(f.proveedor_id), condicion_pago: tx(f.condicion_pago), entrega: tx(f.entrega), notas: tx(f.notas), fecha: f.fecha }
    if (nueva) {
      const { data, error } = await supabase.from('adm_ordenes_compra').insert({ ...cab, solicitud_id: solicitud }).select('id').single()
      if (error) { setMsg({ error: textoError(error.message) }); return }
      const { error: e2 } = await supabase.from('adm_oc_items').insert(filas.map((x) => ({ ...x, oc_id: data.id })))
      if (e2) { setMsg({ error: textoError(e2.message) }); return }
      avisarCambio(); nav(`/administracion/ordenes/${data.id}`, { replace: true }); return
    }
    const { error } = await supabase.from('adm_ordenes_compra').update(cab).eq('id', oc!.id)
    if (error) { setMsg({ error: textoError(error.message) }); return }
    await supabase.from('adm_oc_items').delete().eq('oc_id', oc!.id)
    const { error: e2 } = await supabase.from('adm_oc_items').insert(filas.map((x) => ({ ...x, oc_id: oc!.id })))
    if (e2) setMsg({ error: textoError(e2.message) }); else { setMsg({ ok: 'Orden guardada.' }); cargar() }
  }

  async function registrarRecepcion() {
    setMsg({})
    const filas = Object.entries(recibir).map(([k, v]) => ({ oc_item_id: Number(k), cantidad: nu(v) ?? 0 })).filter((x) => x.cantidad > 0)
    if (!filas.length) { setMsg({ error: 'Poné cuánto llegó de cada renglón.' }); return }
    const { data, error } = await supabase.from('adm_recepciones').insert({ oc_id: oc!.id, remito: tx(remito) }).select('id').single()
    if (error) { setMsg({ error: textoError(error.message) }); return }
    const { error: e2 } = await supabase.from('adm_recepcion_items').insert(filas.map((x) => ({ ...x, recepcion_id: data.id })))
    if (e2) { await supabase.from('adm_recepciones').delete().eq('id', data.id); setMsg({ error: textoError(e2.message) }); return }
    const alStock = filas.filter((x) => items.find((i) => i.id === x.oc_item_id)?.repuesto_id).length
    setMsg({ ok: `Recepción registrada${alStock ? `: ${alStock} renglones entraron al stock de repuestos` : ''}.` }); setRecibir({}); setRemito(''); cargar(); avisarCambio()
  }
  async function anular() {
    if (!window.confirm(`¿Anular la orden de compra Nº ${oc!.id}?`)) return
    const { error } = await supabase.from('adm_ordenes_compra').update({ estado: 'anulada' }).eq('id', oc!.id)
    if (error) setMsg({ error: textoError(error.message) }); else { cargar(); avisarCambio() }
  }

  return (
    <>
      <p className="small no-imprimir"><Link to="/administracion/ordenes">← Órdenes de compra</Link></p>
      <h1>{nueva ? 'Nueva orden de compra' : <>Orden de compra Nº {oc!.id} <Pill e={oc!.estado} mapa={EST_OC} /></>}</h1>
      {!nueva && <p className="sub">{oc!.proveedor}{prov?.cuit ? ` · CUIT ${cuitF(prov.cuit)}` : ''} · {fd(oc!.fecha)}{oc!.solicitud_id ? ` · Solicitud Nº ${oc!.solicitud_id}` : ''}</p>}
      {nueva && solicitud && <p className="sub">Desde la solicitud Nº {solicitud}. Completá el proveedor y los precios.</p>}
      <Aviso {...msg} />

      <form className="card stack mt" onSubmit={guardar}>
        <div className="campos">
          <label className="campo">Proveedor<select required value={f.proveedor_id} onChange={(e) => setF({ ...f, proveedor_id: e.target.value })} disabled={!editable}>
            <option value="">Elegí…</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
            {editable && <span className="ayuda"><Link to="/administracion/proveedores?nuevo=1">¿No está? Cargalo</Link></span>}</label>
          <label className="campo">Fecha<input type="date" value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} disabled={!editable} /></label>
          <label className="campo">Condición de pago<input value={f.condicion_pago} onChange={(e) => setF({ ...f, condicion_pago: e.target.value })} placeholder={prov?.plazo_pago_dias ? `${prov.plazo_pago_dias} días` : '30 días, contado…'} disabled={!editable} /></label>
          <label className="campo">Entrega<input value={f.entrega} onChange={(e) => setF({ ...f, entrega: e.target.value })} placeholder="Retira Serco / en planta" disabled={!editable} /></label>
        </div>
        <div className="tw"><table className="items-edit">
          <thead><tr><th>Descripción</th><th style={{ width: 90 }}>Cantidad</th><th style={{ width: 70 }}>Unidad</th><th style={{ width: 130 }}>Precio unitario sin IVA</th><th style={{ width: 80 }}>IVA %</th><th style={{ width: 220 }}>Repuesto del stock</th><th className="n">Subtotal</th>{!nueva && <th className="n">Recibido</th>}<th></th></tr></thead>
          <tbody>{items.map((i, j) => (
            <tr key={j}>
              <td><input value={i.descripcion} onChange={(e) => setI(j, 'descripcion', e.target.value)} disabled={!editable} aria-label="Descripción" /></td>
              <td><input inputMode="decimal" value={i.cantidad} onChange={(e) => setI(j, 'cantidad', e.target.value)} disabled={!editable} aria-label="Cantidad" /></td>
              <td><input value={i.unidad} onChange={(e) => setI(j, 'unidad', e.target.value)} disabled={!editable} aria-label="Unidad" /></td>
              <td><input inputMode="decimal" value={i.precio_unitario} onChange={(e) => setI(j, 'precio_unitario', e.target.value)} disabled={!editable} aria-label="Precio unitario" /></td>
              <td><select value={String(i.alicuota_iva)} onChange={(e) => setI(j, 'alicuota_iva', e.target.value)} disabled={!editable} aria-label="IVA">{['21', '10.5', '27', '0'].map((a) => <option key={a} value={a}>{a}</option>)}</select></td>
              <td><select value={i.repuesto_id ?? ''} disabled={!editable} aria-label="Repuesto del stock" onChange={(e) => {
                const r = repuestos.find((x) => x.id === Number(e.target.value))
                setItems(items.map((x, k) => (k === j ? { ...x, repuesto_id: r?.id ?? null, descripcion: x.descripcion || r?.descripcion || '', unidad: r?.unidad ?? x.unidad, precio_unitario: x.precio_unitario || (r?.costo ? String(r.costo) : '') } : x)))
              }}><option value="">—</option>{repuestos.map((r) => <option key={r.id} value={r.id}>{r.descripcion}</option>)}</select></td>
              <td className="n">{pesos((nu(String(i.cantidad)) ?? 0) * (nu(String(i.precio_unitario)) ?? 0))}</td>
              {!nueva && <td className="n">{cant(i.recibido ?? 0)} de {cant(Number(i.cantidad))}</td>}
              <td>{editable && items.length > 1 && <button type="button" className="link small" onClick={() => setItems(items.filter((_, k) => k !== j))}>Quitar</button>}</td>
            </tr>))}</tbody>
        </table></div>
        {editable && <div className="bar no-imprimir"><button type="button" onClick={() => setItems([...items, vacio()])}>Agregar renglón</button></div>}
        <table className="compacta totales"><tbody>
          <tr><td>Neto</td><td className="n">{pesos(neto)}</td></tr><tr><td>IVA</td><td className="n">{pesos(iva)}</td></tr>
          <tr><td><b>Total</b></td><td className="n"><b>{pesos(neto + iva)}</b></td></tr></tbody></table>
        <label className="campo">Notas<input value={f.notas} onChange={(e) => setF({ ...f, notas: e.target.value })} disabled={!editable} /></label>
        <div className="bar no-imprimir">
          {editable && <button className="pri">{nueva ? 'Emitir la orden de compra' : 'Guardar cambios'}</button>}
          {!nueva && <button type="button" onClick={() => window.print()}>Imprimir</button>}
          {!nueva && puedeEditar && oc!.estado === 'emitida' && <button type="button" className="peligro" onClick={anular}>Anular</button>}
        </div>
      </form>

      {!nueva && oc!.estado !== 'anulada' && <section className="card mt no-imprimir">
        <h2>Recepción</h2>
        {recepciones.length > 0 && <ul className="small">{recepciones.map((r) => <li key={r.id}>{fd(r.fecha)}{r.remito ? ` · remito ${r.remito}` : ''} · {r.adm_recepcion_items.map((x) => `${cant(x.cantidad)} ${items.find((i) => i.id === x.oc_item_id)?.descripcion ?? ''}`).join(', ')}{r.perfiles ? ` · recibió ${r.perfiles.nombre}` : ''}</li>)}</ul>}
        {oc!.estado !== 'recibida' && puedeEditar && <div className="stack">
          <table className="compacta"><thead><tr><th>Renglón</th><th className="n">Falta</th><th style={{ width: 140 }}>Llegó ahora</th></tr></thead>
            <tbody>{items.filter((i) => i.id && Number(i.recibido ?? 0) < Number(i.cantidad)).map((i) => (
              <tr key={i.id}><td>{i.descripcion}{i.repuesto_id && <span className="small muted"> · entra al stock</span>}</td><td className="n">{cant(Number(i.cantidad) - Number(i.recibido ?? 0))} {i.unidad}</td>
                <td><input inputMode="decimal" value={recibir[i.id!] ?? ''} onChange={(e) => setRecibir({ ...recibir, [i.id!]: e.target.value })} aria-label={`Llegó de ${i.descripcion}`} /></td></tr>))}
            </tbody></table>
          <div className="bar">
            <button type="button" onClick={() => setRecibir(Object.fromEntries(items.filter((i) => i.id).map((i) => [i.id!, String(Number(i.cantidad) - Number(i.recibido ?? 0))])))}>Llegó todo</button>
            <input placeholder="Nº de remito" value={remito} onChange={(e) => setRemito(e.target.value)} />
            <button className="pri" onClick={registrarRecepcion}>Registrar la recepción</button>
          </div>
        </div>}
      </section>}

      {!nueva && <section className="card mt no-imprimir">
        <h2>Factura del proveedor</h2>
        {facturas.length ? <ul>{facturas.map((x) => <li key={x.id}>Factura {x.tipo} {x.punto_venta ?? ''}-{x.numero ?? ''} · {pesos(x.total)} · {x.estado}</li>)}</ul> : <p className="muted">Todavía no se cargó la factura de esta orden.</p>}
        {puedeEditar && <Link to={`/administracion/proveedores/${oc!.proveedor_id}?factura_oc=${oc!.id}`}><button>Cargar la factura de esta orden</button></Link>}
      </section>}
    </>
  )
}
