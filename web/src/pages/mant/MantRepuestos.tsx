import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { avisarCambio, Aviso, cant, fd, hoyAR, nu, pesos, textoError, tx, useProveedores, type Repuesto } from './comun'

interface Mov { fecha: string; tipo: 'entrada' | 'uso'; cantidad: number; costo: number | null; detalle: string; enlace?: string }

// Repuestos: stock, mínimo y último costo. Las compras suman al stock; los repuestos usados en una orden restan.
export default function MantRepuestos() {
  const { puedeEditar } = useAuth()
  const proveedores = useProveedores()
  const [lista, setLista] = useState<Repuesto[] | null>(null)
  const [buscar, setBuscar] = useState('')
  const [soloBajos, setSoloBajos] = useState(false)
  const [form, setForm] = useState<Repuesto | 'nuevo' | null>(null)
  const [entrada, setEntrada] = useState(false)
  const [elegido, setElegido] = useState<Repuesto | null>(null)
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})

  const cargar = () => supabase.from('mant_repuestos').select('*').eq('activo', true).order('descripcion').then(({ data }) => {
    const l = (data ?? []) as Repuesto[]
    setLista(l)
    setElegido((e) => (e ? l.find((x) => x.id === e.id) ?? null : null))
    avisarCambio()
  })
  useEffect(() => { cargar() }, [])

  const bajo = (r: Repuesto) => Number(r.stock_minimo) > 0 && Number(r.stock) < Number(r.stock_minimo)
  const vis = (lista ?? []).filter((r) => (!soloBajos || bajo(r)) && `${r.descripcion} ${r.codigo ?? ''} ${r.ubicacion ?? ''}`.toLowerCase().includes(buscar.toLowerCase()))
  const valor = (lista ?? []).reduce((s, r) => s + Math.max(0, Number(r.stock)) * Number(r.costo ?? 0), 0)

  return (
    <>
      <h1>Repuestos</h1>
      <p className="sub">Stock de repuestos e insumos. Valor del stock: <b>{pesos(valor)}</b>.</p>
      <div className="bar">
        {puedeEditar && <>
          <button className="pri" onClick={() => { setEntrada(!entrada); setForm(null) }}>Cargar una compra (entrada)</button>
          <button onClick={() => { setForm(form === 'nuevo' ? null : 'nuevo'); setEntrada(false) }}>Nuevo repuesto</button>
        </>}
        <input placeholder="Buscar repuesto, código o ubicación" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <label className="small"><input type="checkbox" checked={soloBajos} onChange={(e) => setSoloBajos(e.target.checked)} /> Solo los que están por debajo del mínimo</label>
      </div>
      <Aviso {...msg} />
      {form && <EditarRepuesto r={form === 'nuevo' ? null : form} listo={(t) => { setForm(null); if (t) setMsg({ ok: t }); cargar() }} />}
      {entrada && lista && <Entrada repuestos={lista} proveedores={proveedores} listo={(t) => { setEntrada(false); setMsg({ ok: t }); cargar() }} />}

      <div className="card mt tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !vis.length ? <p className="muted">{lista.length ? 'Ningún repuesto con ese filtro.' : 'Todavía no hay repuestos cargados.'}</p> : (
          <table>
            <thead><tr><th>Repuesto</th><th>Código</th><th>Ubicación</th><th className="n">Stock</th><th className="n">Mínimo</th><th className="n">Último costo</th><th></th></tr></thead>
            <tbody>{vis.map((r) => (
              <tr key={r.id} className="fila" onClick={() => setElegido(elegido?.id === r.id ? null : r)}>
                <td><b>{r.descripcion}</b></td><td>{r.codigo ?? '—'}</td><td>{r.ubicacion ?? '—'}</td>
                <td className="n">{bajo(r) ? <span className="pill bad">{cant(r.stock)} {r.unidad}</span> : <>{cant(r.stock)} {r.unidad}</>}</td>
                <td className="n">{Number(r.stock_minimo) ? cant(r.stock_minimo) : '—'}</td><td className="n">{pesos(r.costo)}</td>
                <td className="n">{puedeEditar && <button className="link small" onClick={(e) => { e.stopPropagation(); setForm(r); setEntrada(false) }}>Editar</button>}</td>
              </tr>))}
            </tbody>
          </table>)}
      </div>
      {elegido && <Movimientos r={elegido} />}
    </>
  )
}

function EditarRepuesto({ r, listo }: { r: Repuesto | null; listo: (texto?: string) => void }) {
  const [f, setF] = useState({ descripcion: r?.descripcion ?? '', codigo: r?.codigo ?? '', unidad: r?.unidad ?? 'u', stock_minimo: r ? String(Number(r.stock_minimo)) : '', ubicacion: r?.ubicacion ?? '', stock: '' })
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function guardar(e: FormEvent) {
    e.preventDefault()
    const fila = { descripcion: f.descripcion.trim(), codigo: tx(f.codigo), unidad: f.unidad.trim() || 'u', stock_minimo: nu(f.stock_minimo) ?? 0, ubicacion: tx(f.ubicacion) }
    const { error } = r ? await supabase.from('mant_repuestos').update(fila).eq('id', r.id)
      : await supabase.from('mant_repuestos').insert({ ...fila, stock: nu(f.stock) ?? 0 })
    if (error) setError(textoError(error.message)); else listo(r ? 'Repuesto actualizado.' : 'Repuesto agregado.')
  }
  async function baja() {
    if (!r || !window.confirm(`¿Dar de baja "${r.descripcion}"? Deja de aparecer en la lista (lo usado en órdenes queda).`)) return
    const { error } = await supabase.from('mant_repuestos').update({ activo: false }).eq('id', r.id)
    if (error) setError(textoError(error.message)); else listo('Repuesto dado de baja.')
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>{r ? `Editar ${r.descripcion}` : 'Nuevo repuesto'}</h2>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Descripción<input required value={f.descripcion} onChange={set('descripcion')} placeholder="Filtro de aceite Mann W 950" /></label>
        <label className="campo">Código<input value={f.codigo} onChange={set('codigo')} /></label>
        <label className="campo">Unidad<input value={f.unidad} onChange={set('unidad')} placeholder="u, l, kg" /></label>
        <label className="campo">Stock mínimo<input inputMode="decimal" value={f.stock_minimo} onChange={set('stock_minimo')} /><span className="ayuda">Avisa cuando queda menos.</span></label>
        <label className="campo">Ubicación<input value={f.ubicacion} onChange={set('ubicacion')} placeholder="Estante 3" /></label>
        {!r && <label className="campo">Stock que hay hoy<input inputMode="decimal" value={f.stock} onChange={set('stock')} /></label>}
      </div>
      {r && <span className="small muted">El stock no se edita a mano: suma con las compras y resta con las órdenes de trabajo.</span>}
      <div className="bar"><button className="pri">Guardar</button><button type="button" onClick={() => listo()}>Cancelar</button>{r && <button type="button" className="peligro" onClick={baja}>Dar de baja</button>}</div>
    </form>
  )
}

function Entrada({ repuestos, proveedores, listo }: { repuestos: Repuesto[]; proveedores: { id: number; nombre: string }[]; listo: (t: string) => void }) {
  const [f, setF] = useState({ repuesto_id: '', cantidad: '', costo: '', proveedor_id: '', factura: '', fecha: hoyAR() })
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function guardar(e: FormEvent) {
    e.preventDefault()
    const r = repuestos.find((x) => x.id === Number(f.repuesto_id))
    const { error } = await supabase.from('mant_compras').insert({ repuesto_id: Number(f.repuesto_id), cantidad: nu(f.cantidad), costo_unitario: nu(f.costo),
      proveedor_id: f.proveedor_id ? Number(f.proveedor_id) : null, factura: tx(f.factura), fecha: f.fecha })
    if (error) setError(textoError(error.message)); else listo(`Entraron ${f.cantidad} ${r?.unidad ?? ''} de ${r?.descripcion}.`)
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>Compra de repuestos</h2>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Repuesto<select required value={f.repuesto_id} onChange={set('repuesto_id')}><option value="">Elegí…</option>
          {repuestos.map((r) => <option key={r.id} value={r.id}>{r.descripcion}{r.codigo ? ` (${r.codigo})` : ''}</option>)}</select></label>
        <label className="campo">Cantidad<input required inputMode="decimal" value={f.cantidad} onChange={set('cantidad')} /></label>
        <label className="campo">Costo unitario ($)<input inputMode="decimal" value={f.costo} onChange={set('costo')} /></label>
        <label className="campo">Proveedor<select value={f.proveedor_id} onChange={set('proveedor_id')}><option value="">—</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
        <label className="campo">Factura<input value={f.factura} onChange={set('factura')} /></label>
        <label className="campo">Fecha<input type="date" required value={f.fecha} onChange={set('fecha')} /></label>
      </div>
      <div><button className="pri">Guardar la compra</button></div>
    </form>
  )
}

function Movimientos({ r }: { r: Repuesto }) {
  const [movs, setMovs] = useState<Mov[] | null>(null)
  useEffect(() => {
    Promise.all([
      supabase.from('mant_compras').select('fecha, cantidad, costo_unitario, factura, mant_proveedores(nombre)').eq('repuesto_id', r.id).order('fecha', { ascending: false }).limit(30),
      supabase.from('mant_orden_repuestos').select('cantidad, costo_unitario, mant_ordenes(id, fecha, fecha_cierre, mant_vehiculos(dominio))').eq('repuesto_id', r.id).order('id', { ascending: false }).limit(30),
    ]).then(([c, u]) => {
      const a: Mov[] = (c.data ?? []).map((x: any) => ({ fecha: x.fecha, tipo: 'entrada', cantidad: x.cantidad, costo: x.costo_unitario, detalle: [x.mant_proveedores?.nombre, x.factura && `factura ${x.factura}`].filter(Boolean).join(' · ') || 'Compra' })) // eslint-disable-line @typescript-eslint/no-explicit-any
      const b: Mov[] = (u.data ?? []).map((x: any) => ({ fecha: x.mant_ordenes?.fecha_cierre ?? x.mant_ordenes?.fecha, tipo: 'uso', cantidad: x.cantidad, costo: x.costo_unitario, detalle: `Orden Nº ${x.mant_ordenes?.id} · ${x.mant_ordenes?.mant_vehiculos?.dominio ?? ''}`, enlace: `/mantenimiento/ordenes/${x.mant_ordenes?.id}` })) // eslint-disable-line @typescript-eslint/no-explicit-any
      setMovs([...a, ...b].sort((x, y) => (y.fecha ?? '').localeCompare(x.fecha ?? '')))
    })
  }, [r.id, r.stock])
  return (
    <section className="card mt tw">
      <h2>Movimientos de {r.descripcion}</h2>
      {movs === null ? <p className="cargando">Cargando…</p> : !movs.length ? <p className="muted">Sin movimientos.</p> : (
        <table className="compacta"><thead><tr><th>Fecha</th><th>Movimiento</th><th className="n">Cantidad</th><th className="n">Costo</th></tr></thead>
          <tbody>{movs.map((m, i) => (
            <tr key={i}><td className="nw">{fd(m.fecha)}</td><td>{m.enlace ? <Link to={m.enlace}>{m.detalle}</Link> : m.detalle}</td>
              <td className="n">{m.tipo === 'entrada' ? '+' : '−'}{cant(m.cantidad)} {r.unidad}</td><td className="n">{pesos(m.costo)}</td></tr>))}
          </tbody></table>)}
    </section>
  )
}
