import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { avisarCambio, Aviso, cant, falta, fd, hoyAR, km, nu, pesos, PillEstado, PillOrden, textoError, tx, useProveedores, useVehiculos, type OrdenVista, type PlanEstado, type Repuesto } from './comun'

interface Usado { id: number; repuesto_id: number; cantidad: number; costo_unitario: number | null; mant_repuestos: { descripcion: string; codigo: string | null; unidad: string } | null }

// Una orden de trabajo: se abre (vehículo, qué pasa o qué service toca), se le cargan los repuestos y lo que se hizo,
// y se cierra. Al cerrarla, las tareas del plan que cubre quedan hechas con el km y la fecha de cierre.
export default function MantOrden() {
  const { id } = useParams()
  const nueva = id === 'nueva'
  const [qs] = useSearchParams()
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const vehiculos = useVehiculos()
  const proveedores = useProveedores()
  const [o, setO] = useState<OrdenVista | null | undefined>(nueva ? null : undefined)
  const [f, setF] = useState({ vehiculo_id: qs.get('vehiculo') ?? '', tipo: qs.get('plan') ? 'preventivo' : 'correctivo', fecha: hoyAR(), km: '', falla: '',
    trabajo: '', proveedor_id: '', costo_mano_obra: '', costo_externo: '', factura: '' })
  const [planes, setPlanes] = useState<PlanEstado[]>([])
  const [tildados, setTildados] = useState<Set<number>>(new Set(qs.get('plan') ? [Number(qs.get('plan'))] : []))
  const [usados, setUsados] = useState<Usado[]>([])
  const [repuestos, setRepuestos] = useState<Repuesto[]>([])
  const [nuevoRep, setNuevoRep] = useState({ repuesto_id: '', cantidad: '1', costo: '' })
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})
  const [guardando, setGuardando] = useState(false)

  const cargar = () => {
    if (nueva) return
    supabase.from('mant_ordenes_vista').select('*').eq('id', Number(id)).maybeSingle().then(({ data }) => {
      const x = data as OrdenVista | null
      setO(x)
      if (x) setF({ vehiculo_id: String(x.vehiculo_id), tipo: x.tipo, fecha: x.fecha, km: x.km != null ? String(x.km) : '', falla: x.falla ?? '', trabajo: x.trabajo ?? '',
        proveedor_id: x.proveedor_id ? String(x.proveedor_id) : '', costo_mano_obra: x.costo_mano_obra ? String(x.costo_mano_obra) : '',
        costo_externo: x.costo_externo ? String(x.costo_externo) : '', factura: x.factura ?? '' })
    })
    supabase.from('mant_orden_planes').select('plan_id').eq('orden_id', Number(id)).then(({ data }) => setTildados(new Set((data ?? []).map((x) => x.plan_id))))
    supabase.from('mant_orden_repuestos').select('id, repuesto_id, cantidad, costo_unitario, mant_repuestos(descripcion, codigo, unidad)').eq('orden_id', Number(id)).order('id')
      .then(({ data }) => setUsados((data ?? []) as unknown as Usado[]))
  }
  useEffect(cargar, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { supabase.from('mant_repuestos').select('*').eq('activo', true).order('descripcion').then(({ data }) => setRepuestos((data ?? []) as Repuesto[])) }, [usados.length])

  // Las tareas del plan del vehículo elegido; en una orden nueva, el km actual del vehículo
  const cargarPlanes = (vid: string) => {
    if (!vid) { setPlanes([]); return }
    supabase.from('mant_planes_estado').select('*').eq('vehiculo_id', Number(vid)).order('tarea').then(({ data }) => setPlanes((data ?? []) as PlanEstado[]))
  }
  useEffect(() => {
    cargarPlanes(f.vehiculo_id)
    if (!f.vehiculo_id) return
    if (nueva && !f.km) { const v = vehiculos.find((x) => x.id === Number(f.vehiculo_id)); if (v?.km_actual) setF((g) => ({ ...g, km: String(v.km_actual) })) }
  }, [f.vehiculo_id, vehiculos.length]) // eslint-disable-line react-hooks/exhaustive-deps

  if (o === undefined) return <p className="cargando">Cargando…</p>
  if (!nueva && o === null) return <p>No existe esa orden. <Link to="/mantenimiento/ordenes">Volver a las órdenes</Link></p>
  const cerrada = o?.estado === 'cerrada'
  const editable = puedeEditar
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const datos = () => ({
    vehiculo_id: Number(f.vehiculo_id), tipo: f.tipo, fecha: f.fecha, km: nu(f.km), falla: tx(f.falla), trabajo: tx(f.trabajo),
    proveedor_id: f.proveedor_id ? Number(f.proveedor_id) : null, costo_mano_obra: nu(f.costo_mano_obra) ?? 0, costo_externo: nu(f.costo_externo) ?? 0, factura: tx(f.factura),
  })
  const vehiculo = vehiculos.find((v) => v.id === Number(f.vehiculo_id))
  const kmBajo = vehiculo && nu(f.km) != null && nu(f.km)! < vehiculo.km_actual

  async function guardarPlanes(oid: number) {
    const { data } = await supabase.from('mant_orden_planes').select('plan_id').eq('orden_id', oid)
    const antes = new Set((data ?? []).map((x) => x.plan_id))
    const sacar = [...antes].filter((p) => !tildados.has(p)), poner = [...tildados].filter((p) => !antes.has(p))
    if (sacar.length) await supabase.from('mant_orden_planes').delete().eq('orden_id', oid).in('plan_id', sacar)
    if (poner.length) { const { error } = await supabase.from('mant_orden_planes').insert(poner.map((plan_id) => ({ orden_id: oid, plan_id }))); if (error) throw error }
  }

  async function guardar(e?: FormEvent, estado?: OrdenVista['estado']) {
    e?.preventDefault(); setMsg({}); setGuardando(true)
    try {
      if (!f.vehiculo_id) throw new Error('Elegí el vehículo.')
      if (estado === 'cerrada' && !tx(f.trabajo) && !tildados.size) throw new Error('Antes de cerrar, escribí qué se hizo (o tildá las tareas del plan que se hicieron).')
      if (nueva) {
        const { data, error } = await supabase.from('mant_ordenes').insert(datos()).select('id').single()
        if (error) throw error
        await guardarPlanes(data.id)
        nav(`/mantenimiento/ordenes/${data.id}`, { replace: true })
        return
      }
      // primero las tareas, así al cerrar quedan hechas con el km y la fecha de esta orden
      await guardarPlanes(o!.id)
      const { error } = await supabase.from('mant_ordenes').update({ ...datos(), ...(estado ? { estado } : {}) }).eq('id', o!.id)
      if (error) throw error
      setMsg({ ok: estado === 'cerrada' ? 'Orden cerrada. Las tareas del plan quedaron hechas.' : estado === 'abierta' ? 'Orden reabierta.' : 'Guardado.' })
      cargar(); cargarPlanes(f.vehiculo_id); avisarCambio()
    } catch (err) {
      setMsg({ error: textoError((err as Error).message ?? String(err)) })
    } finally { setGuardando(false) }
  }

  async function agregarRepuesto() {
    const r = repuestos.find((x) => x.id === Number(nuevoRep.repuesto_id))
    const c = nu(nuevoRep.cantidad)
    if (!r || !c || c <= 0) { setMsg({ error: 'Elegí el repuesto y la cantidad.' }); return }
    const { error } = await supabase.from('mant_orden_repuestos').insert({ orden_id: o!.id, repuesto_id: r.id, cantidad: c, costo_unitario: nu(nuevoRep.costo) ?? r.costo })
    if (error) { setMsg({ error: textoError(error.message) }); return }
    setMsg(Number(r.stock) < c ? { ok: `Agregado. Ojo: en el stock había ${cant(r.stock)} ${r.unidad}; quedó en negativo hasta que cargues la compra.` } : {})
    setNuevoRep({ repuesto_id: '', cantidad: '1', costo: '' }); cargar()
  }
  async function quitarRepuesto(u: Usado) {
    if (!window.confirm(`¿Quitar ${u.mant_repuestos?.descripcion} de la orden? Vuelve al stock.`)) return
    const { error } = await supabase.from('mant_orden_repuestos').delete().eq('id', u.id)
    if (error) setMsg({ error: textoError(error.message) }); else cargar()
  }

  const totalRep = usados.reduce((s, u) => s + Number(u.cantidad) * Number(u.costo_unitario ?? 0), 0)
  const total = totalRep + (nu(f.costo_mano_obra) ?? 0) + (nu(f.costo_externo) ?? 0)
  const repElegido = repuestos.find((x) => x.id === Number(nuevoRep.repuesto_id))

  return (
    <>
      <p className="small"><Link to="/mantenimiento/ordenes">← Órdenes de trabajo</Link></p>
      <h1>{nueva ? 'Nueva orden de trabajo' : <>Orden Nº {o!.id} <PillOrden e={o!.estado} /></>}</h1>
      {!nueva && <p className="sub">{o!.dominio} · abierta el {fd(o!.fecha)}{o!.fecha_cierre ? ` · cerrada el ${fd(o!.fecha_cierre)}` : ''}</p>}
      <Aviso {...msg} />

      <form className="card stack mt" onSubmit={(e) => guardar(e)}>
        <div className="campos">
          <label className="campo">Vehículo<select required value={f.vehiculo_id} onChange={(e) => { setF({ ...f, vehiculo_id: e.target.value, km: '' }); setTildados(new Set()) }} disabled={!nueva}>
            <option value="">Elegí…</option>{vehiculos.map((v) => <option key={v.id} value={v.id}>{v.dominio}{v.marca ? ` · ${v.marca} ${v.modelo ?? ''}` : ''}</option>)}</select></label>
          <label className="campo">Tipo<select value={f.tipo} onChange={set('tipo')}><option value="preventivo">Service (preventivo)</option><option value="correctivo">Reparación (falla)</option></select></label>
          <label className="campo">Fecha<input type="date" required value={f.fecha} onChange={set('fecha')} /></label>
          <label className="campo">Km del vehículo<input inputMode="numeric" value={f.km} onChange={set('km')} />
            {kmBajo && <span className="ayuda" style={{ color: 'var(--haz)' }}>Es menos que el último km cargado ({km(vehiculo!.km_actual)}).</span>}</label>
          <label className="campo">Taller<select value={f.proveedor_id} onChange={set('proveedor_id')}><option value="">Taller propio</option>
            {proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
        </div>
        <label className="campo">{f.tipo === 'preventivo' ? 'Qué se pide (opcional)' : 'Qué pasa / falla reportada'}<textarea value={f.falla} onChange={set('falla')} /></label>

        {planes.length > 0 && <fieldset className="tareas-plan">
          <legend>Tareas del plan que cubre esta orden</legend>
          {planes.map((p) => (
            <label key={p.id}><input type="checkbox" checked={tildados.has(p.id)} onChange={(e) => {
              const s = new Set(tildados); if (e.target.checked) s.add(p.id); else s.delete(p.id); setTildados(s)
              if (e.target.checked && f.tipo === 'correctivo' && !tildados.size) setF((g) => ({ ...g, tipo: 'preventivo' }))
            }} /> {p.tarea} <PillEstado e={p.estado} /> <span className="small muted">{falta(p)}</span></label>))}
        </fieldset>}

        {!nueva && <>
          <label className="campo">Trabajo realizado<textarea value={f.trabajo} onChange={set('trabajo')} placeholder="Qué se hizo, qué se cambió, observaciones" /></label>
          <div className="campos">
            <label className="campo">Mano de obra ($)<input inputMode="decimal" value={f.costo_mano_obra} onChange={set('costo_mano_obra')} /></label>
            <label className="campo">Factura del taller externo ($)<input inputMode="decimal" value={f.costo_externo} onChange={set('costo_externo')} /></label>
            <label className="campo">Nº de factura<input value={f.factura} onChange={set('factura')} /></label>
          </div>
        </>}

        {editable && <div className="bar">
          {nueva ? <button className="pri" disabled={guardando}>Abrir la orden</button> : <>
            <button disabled={guardando}>Guardar</button>
            {o!.estado === 'abierta' && <button type="button" disabled={guardando} onClick={() => guardar(undefined, 'en_curso')}>Pasar a en curso</button>}
            {!cerrada && <button type="button" className="pri" disabled={guardando} onClick={() => guardar(undefined, 'cerrada')}>Cerrar la orden</button>}
            {cerrada && <button type="button" disabled={guardando} onClick={() => guardar(undefined, 'abierta')}>Reabrir</button>}
          </>}
        </div>}
      </form>

      {!nueva && <section className="card mt">
        <h2>Repuestos usados</h2>
        {usados.length > 0 && <div className="tw"><table className="compacta">
          <thead><tr><th>Repuesto</th><th className="n">Cantidad</th><th className="n">Costo unitario</th><th className="n">Subtotal</th><th></th></tr></thead>
          <tbody>{usados.map((u) => (
            <tr key={u.id}><td>{u.mant_repuestos?.descripcion}{u.mant_repuestos?.codigo && <span className="small muted"> · {u.mant_repuestos.codigo}</span>}</td>
              <td className="n">{cant(u.cantidad)} {u.mant_repuestos?.unidad}</td><td className="n">{pesos(u.costo_unitario)}</td>
              <td className="n">{pesos(Number(u.cantidad) * Number(u.costo_unitario ?? 0))}</td>
              <td className="n">{editable && <button className="link small" onClick={() => quitarRepuesto(u)}>Quitar</button>}</td></tr>))}
          </tbody></table></div>}
        {editable && <div className="bar mt">
          <select value={nuevoRep.repuesto_id} onChange={(e) => setNuevoRep({ ...nuevoRep, repuesto_id: e.target.value, costo: '' })} aria-label="Repuesto">
            <option value="">Agregar un repuesto…</option>
            {repuestos.map((r) => <option key={r.id} value={r.id}>{r.descripcion}{r.codigo ? ` (${r.codigo})` : ''} · stock {cant(r.stock)} {r.unidad}</option>)}
          </select>
          <input style={{ width: 90 }} inputMode="decimal" value={nuevoRep.cantidad} onChange={(e) => setNuevoRep({ ...nuevoRep, cantidad: e.target.value })} aria-label="Cantidad" />
          <input style={{ width: 130 }} inputMode="decimal" value={nuevoRep.costo} placeholder={repElegido?.costo ? `$ ${repElegido.costo}` : 'Costo unitario'} onChange={(e) => setNuevoRep({ ...nuevoRep, costo: e.target.value })} aria-label="Costo unitario" />
          <button type="button" disabled={!nuevoRep.repuesto_id} onClick={agregarRepuesto}>Agregar</button>
          <Link to="/mantenimiento/repuestos" className="small">¿No está? Cargalo en Repuestos</Link>
        </div>}
        <table className="compacta mt totales"><tbody>
          <tr><td>Repuestos</td><td className="n">{pesos(totalRep)}</td></tr>
          <tr><td>Mano de obra</td><td className="n">{pesos(nu(f.costo_mano_obra) ?? 0)}</td></tr>
          <tr><td>Taller externo</td><td className="n">{pesos(nu(f.costo_externo) ?? 0)}</td></tr>
          <tr><td><b>Total de la orden</b></td><td className="n"><b>{pesos(total)}</b></td></tr>
        </tbody></table>
      </section>}
    </>
  )
}
