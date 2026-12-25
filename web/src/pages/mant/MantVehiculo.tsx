import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { avisarCambio, Aviso, cant, falta, fd, km, nu, pesos, PillEstado, PillOrden, PLAN_TIPICO, textoError, TIPOS_VEHICULO, tx, type OrdenVista, type PlanEstado, type Vehiculo } from './comun'

interface Lectura { id: number; fecha: string; km: number | null; litros: number | null; importe: number | null; notas: string | null }
interface Gasto { mes: string; repuestos: number; mano_obra: number; externo: number; combustible: number; litros: number; total: number }

// Ficha de un vehículo: datos, plan de service con su estado, órdenes de trabajo, km y combustible, y gasto por mes.
export default function MantVehiculo() {
  const { id } = useParams()
  const vid = Number(id)
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const [v, setV] = useState<Vehiculo | null | undefined>(undefined)
  const [planes, setPlanes] = useState<PlanEstado[]>([])
  const [ordenes, setOrdenes] = useState<OrdenVista[]>([])
  const [lecturas, setLecturas] = useState<Lectura[]>([])
  const [gastos, setGastos] = useState<Gasto[]>([])
  const [editando, setEditando] = useState(false)
  const [plan, setPlan] = useState<PlanEstado | 'nuevo' | null>(null)
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})

  const cargar = () => {
    supabase.from('mant_vehiculos').select('*').eq('id', vid).maybeSingle().then(({ data }) => setV(data as Vehiculo | null))
    supabase.from('mant_planes_estado').select('*').eq('vehiculo_id', vid).order('tarea').then(({ data }) => { setPlanes((data ?? []) as PlanEstado[]); avisarCambio() })
    supabase.from('mant_ordenes_vista').select('*').eq('vehiculo_id', vid).order('fecha', { ascending: false }).limit(30).then(({ data }) => setOrdenes((data ?? []) as OrdenVista[]))
    supabase.from('mant_lecturas').select('id, fecha, km, litros, importe, notas').eq('vehiculo_id', vid).order('fecha', { ascending: false }).order('id', { ascending: false }).limit(40)
      .then(({ data }) => setLecturas((data ?? []) as Lectura[]))
    supabase.from('mant_gastos_mes').select('*').eq('vehiculo_id', vid).order('mes', { ascending: false }).limit(12).then(({ data }) => setGastos((data ?? []) as Gasto[]))
  }
  useEffect(cargar, [vid]) // eslint-disable-line react-hooks/exhaustive-deps

  if (v === undefined) return <p className="cargando">Cargando…</p>
  if (v === null) return <p>No existe ese vehículo. <Link to="/mantenimiento/vehiculos">Volver a la lista</Link></p>

  // Consumo: litros cargados entre la primera y la última lectura con km, sobre los km recorridos
  const conKm = lecturas.filter((l) => l.km != null).sort((a, b) => a.km! - b.km!)
  let consumo: number | null = null
  if (conKm.length >= 2) {
    const desde = conKm[0], hasta = conKm[conKm.length - 1]
    const litros = lecturas.filter((l) => l.litros && l.km != null && l.km > desde.km! && l.km <= hasta.km!).reduce((s, l) => s + Number(l.litros), 0)
    const rec = hasta.km! - desde.km!
    if (rec > 0 && litros > 0) consumo = (litros / rec) * 100
  }

  async function plantilla() {
    const ya = new Set(planes.map((p) => p.tarea.toLowerCase()))
    const filas = PLAN_TIPICO.filter((p) => !ya.has(p.tarea.toLowerCase())).map((p) => ({ ...p, vehiculo_id: vid }))
    const { error } = await supabase.from('mant_planes').insert(filas)
    setMsg(error ? { error: textoError(error.message) } : { ok: `Se agregaron ${filas.length} tareas. Ajustá los intervalos y cargá cuándo se hizo cada una por última vez.` })
    cargar()
  }

  return (
    <>
      <p className="small"><Link to="/mantenimiento/vehiculos">← Vehículos</Link></p>
      <h1>{v.dominio}</h1>
      <p className="sub">{[TIPOS_VEHICULO[v.tipo], v.marca, v.modelo, v.anio].filter(Boolean).join(' · ')}{v.camion_id ? ' · camión de la flota de residuos' : ''}{!v.activo ? ' · DADO DE BAJA' : ''}</p>
      <Aviso {...msg} />

      <div className="grid k4">
        <div className="card kpi"><div className="v">{km(v.km_actual)}</div><div className="l">{v.km_fecha ? `al ${fd(v.km_fecha)}` : 'sin lecturas de km'}</div></div>
        <div className={`card kpi ${planes.some((p) => p.estado === 'vencido') ? 'alerta' : ''}`}><div className="v">{planes.filter((p) => p.estado === 'vencido').length}</div><div className="l">tareas de service vencidas</div></div>
        <div className="card kpi"><div className="v">{consumo == null ? '—' : cant(consumo)}</div><div className="l">litros cada 100 km</div></div>
        <div className="card kpi"><div className="v">{pesos(gastos.slice(0, 12).reduce((s, g) => s + Number(g.total), 0))}</div><div className="l">gastado en los últimos 12 meses</div></div>
      </div>

      <div className="bar mt">
        {puedeEditar && <>
          <button className="pri" onClick={() => nav(`/mantenimiento/ordenes/nueva?vehiculo=${vid}`)}>Nueva orden de trabajo</button>
          <button onClick={() => nav(`/mantenimiento/km?vehiculo=${vid}`)}>Cargar km o combustible</button>
          <button onClick={() => setEditando(!editando)}>Editar datos</button>
        </>}
      </div>
      {editando && <EditarVehiculo v={v} listo={() => { setEditando(false); cargar() }} />}

      <section className="card mt">
        <div className="bar" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Plan de service</h2>
          {puedeEditar && <div className="bar" style={{ margin: 0 }}>
            <button onClick={() => setPlan('nuevo')}>Agregar tarea</button>
            {!planes.length && <button onClick={plantilla}>Cargar un plan típico</button>}
          </div>}
        </div>
        {plan && <EditarPlan vid={vid} p={plan === 'nuevo' ? null : plan} listo={() => { setPlan(null); cargar() }} />}
        {!planes.length ? <p className="muted">Sin plan de service. Agregá las tareas (cambio de aceite, filtros, frenos…) con cada cuántos km o días se hacen.</p> : (
          <div className="tw"><table className="compacta">
            <thead><tr><th>Tarea</th><th>Cada</th><th>Última vez</th><th>Próxima</th><th>Estado</th><th></th></tr></thead>
            <tbody>{planes.map((p) => (
              <tr key={p.id}>
                <td>{p.tarea}</td>
                <td className="nw">{[p.cada_km && km(p.cada_km), p.cada_dias && `${p.cada_dias} días`].filter(Boolean).join(' o ')}</td>
                <td className="nw">{[p.ultimo_km != null && km(p.ultimo_km), p.ultima_fecha && fd(p.ultima_fecha)].filter(Boolean).join(' · ') || '—'}</td>
                <td className="nw">{[p.proximo_km != null && km(p.proximo_km), p.proxima_fecha && fd(p.proxima_fecha)].filter(Boolean).join(' · ') || '—'}<br /><span className="small muted">{falta(p)}</span></td>
                <td><PillEstado e={p.estado} /></td>
                <td className="n nw">{puedeEditar && <>
                  <button className="small" onClick={() => nav(`/mantenimiento/ordenes/nueva?vehiculo=${vid}&plan=${p.id}`)}>Abrir orden</button>{' '}
                  <button className="link small" onClick={() => setPlan(p)}>Editar</button></>}</td>
              </tr>))}
            </tbody>
          </table></div>)}
      </section>

      <div className="grid c2 mt">
        <section className="card">
          <h2>Órdenes de trabajo</h2>
          {!ordenes.length ? <p className="muted">Todavía no tiene órdenes.</p> : <div className="tw"><table className="compacta"><tbody>
            {ordenes.map((o) => (
              <tr key={o.id} className="fila" onClick={() => nav(`/mantenimiento/ordenes/${o.id}`)}>
                <td className="nw">Nº {o.id}<br /><span className="small muted">{fd(o.fecha_cierre ?? o.fecha)}</span></td>
                <td>{o.tipo === 'preventivo' ? 'Service' : 'Reparación'}<br /><span className="small muted">{o.trabajo ?? o.falla ?? o.tareas ?? ''}</span></td>
                <td className="n"><PillOrden e={o.estado} /><br /><span className="small">{pesos(o.costo_total)}</span></td>
              </tr>))}
          </tbody></table></div>}
        </section>
        <section className="card">
          <h2>Km y combustible</h2>
          {!lecturas.length ? <p className="muted">Sin lecturas.</p> : <div className="tw"><table className="compacta">
            <thead><tr><th>Fecha</th><th className="n">Km</th><th className="n">Litros</th><th className="n">Importe</th></tr></thead>
            <tbody>{lecturas.slice(0, 12).map((l) => (
              <tr key={l.id}><td className="nw">{fd(l.fecha)}</td><td className="n">{l.km != null ? km(l.km) : '—'}</td><td className="n">{l.litros != null ? cant(l.litros) : '—'}</td><td className="n">{pesos(l.importe)}</td></tr>))}
            </tbody></table></div>}
        </section>
      </div>

      {gastos.some((g) => Number(g.total) > 0) && <section className="card mt tw">
        <h2>Gasto por mes</h2>
        <table className="compacta">
          <thead><tr><th>Mes</th><th className="n">Repuestos</th><th className="n">Mano de obra</th><th className="n">Talleres</th><th className="n">Combustible</th><th className="n">Total</th></tr></thead>
          <tbody>{gastos.filter((g) => Number(g.total) > 0).map((g) => (
            <tr key={g.mes}><td>{g.mes.slice(5, 7)}/{g.mes.slice(0, 4)}</td><td className="n">{pesos(g.repuestos)}</td><td className="n">{pesos(g.mano_obra)}</td><td className="n">{pesos(g.externo)}</td>
              <td className="n">{pesos(g.combustible)}{Number(g.litros) ? <span className="small muted"> · {cant(g.litros)} l</span> : null}</td><td className="n"><b>{pesos(g.total)}</b></td></tr>))}
          </tbody>
        </table>
      </section>}
    </>
  )
}

function EditarVehiculo({ v, listo }: { v: Vehiculo; listo: () => void }) {
  const [f, setF] = useState({ dominio: v.dominio, tipo: v.tipo, marca: v.marca ?? '', modelo: v.modelo ?? '', anio: v.anio ? String(v.anio) : '', combustible: v.combustible, notas: v.notas ?? '', activo: v.activo })
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function guardar(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('mant_vehiculos').update({ dominio: f.dominio, tipo: f.tipo, marca: tx(f.marca), modelo: tx(f.modelo), anio: nu(f.anio), combustible: f.combustible, notas: tx(f.notas), activo: f.activo }).eq('id', v.id)
    if (error) setError(textoError(error.message)); else listo()
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Dominio<input required value={f.dominio} onChange={set('dominio')} /></label>
        <label className="campo">Tipo<select value={f.tipo} onChange={set('tipo')}>{Object.entries(TIPOS_VEHICULO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="campo">Marca<input value={f.marca} onChange={set('marca')} /></label>
        <label className="campo">Modelo<input value={f.modelo} onChange={set('modelo')} /></label>
        <label className="campo">Año<input inputMode="numeric" value={f.anio} onChange={set('anio')} /></label>
        <label className="campo">Combustible<select value={f.combustible} onChange={set('combustible')}><option value="gasoil">Gasoil</option><option value="nafta">Nafta</option><option value="gnc">GNC</option><option value="otro">Otro</option></select></label>
      </div>
      <label className="campo">Notas<textarea value={f.notas} onChange={set('notas')} /></label>
      <label><input type="checkbox" checked={!f.activo} onChange={(e) => setF({ ...f, activo: !e.target.checked })} /> Dado de baja (ya no se usa)</label>
      <div><button className="pri">Guardar</button></div>
    </form>
  )
}

function EditarPlan({ vid, p, listo }: { vid: number; p: PlanEstado | null; listo: () => void }) {
  const [f, setF] = useState({ tarea: p?.tarea ?? '', cada_km: p?.cada_km ? String(p.cada_km) : '', cada_dias: p?.cada_dias ? String(p.cada_dias) : '',
    ultimo_km: p?.ultimo_km != null ? String(p.ultimo_km) : '', ultima_fecha: p?.ultima_fecha ?? '', notas: p?.notas ?? '' })
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function guardar(e: FormEvent) {
    e.preventDefault(); setError(null)
    const fila = { tarea: f.tarea.trim(), cada_km: nu(f.cada_km), cada_dias: nu(f.cada_dias), ultimo_km: nu(f.ultimo_km), ultima_fecha: f.ultima_fecha || null, notas: tx(f.notas) }
    if (!fila.cada_km && !fila.cada_dias) { setError('Poné cada cuántos km o cada cuántos días se hace (o las dos cosas).'); return }
    const { error } = p ? await supabase.from('mant_planes').update(fila).eq('id', p.id) : await supabase.from('mant_planes').insert({ ...fila, vehiculo_id: vid })
    if (error) setError(textoError(error.message)); else listo()
  }
  async function quitar() {
    if (!p || !window.confirm(`¿Quitar "${p.tarea}" del plan de este vehículo?`)) return
    const { error } = await supabase.from('mant_planes').update({ activo: false }).eq('id', p.id)
    if (error) setError(textoError(error.message)); else listo()
  }
  return (
    <form className="stack sub-form" onSubmit={guardar}>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Tarea<input required value={f.tarea} onChange={set('tarea')} placeholder="Cambio de aceite y filtros" /></label>
        <label className="campo">Cada cuántos km<input inputMode="numeric" value={f.cada_km} onChange={set('cada_km')} placeholder="10000" /></label>
        <label className="campo">Cada cuántos días<input inputMode="numeric" value={f.cada_dias} onChange={set('cada_dias')} placeholder="180" /></label>
        <label className="campo">Km de la última vez<input inputMode="numeric" value={f.ultimo_km} onChange={set('ultimo_km')} /></label>
        <label className="campo">Fecha de la última vez<input type="date" value={f.ultima_fecha} onChange={set('ultima_fecha')} /></label>
      </div>
      <span className="small muted">Vence lo que llegue primero: los km o los días. Al cerrar una orden de trabajo con esta tarea, la última vez se actualiza sola.</span>
      <div className="bar"><button className="pri">Guardar</button><button type="button" onClick={listo}>Cancelar</button>{p && <button type="button" className="peligro" onClick={quitar}>Quitar del plan</button>}</div>
    </form>
  )
}
