import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { Aviso, fd, km, nu, PillEstado, textoError, TIPOS_VEHICULO, tx, type PlanEstado, type Vehiculo } from './comun'

interface CamionFlota { id: number; patente: string; tipo: string | null; transportistas: { nombre: string } | null }
const PEOR: PlanEstado['estado'][] = ['vencido', 'proximo', 'sin_datos', 'al_dia']

// Lista de vehículos con el estado de su service. Alta a mano o trayendo los camiones de la flota de residuos.
export default function MantVehiculos() {
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const [lista, setLista] = useState<Vehiculo[] | null>(null)
  const [estados, setEstados] = useState<Record<number, PlanEstado['estado']>>({})
  const [abiertas, setAbiertas] = useState<Record<number, number>>({})
  const [verBajas, setVerBajas] = useState(false)
  const [form, setForm] = useState<null | 'nuevo' | 'flota'>(null)
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({})

  const cargar = () => {
    let q = supabase.from('mant_vehiculos').select('*').order('dominio')
    if (!verBajas) q = q.eq('activo', true)
    q.then(({ data }) => setLista((data ?? []) as Vehiculo[]))
    supabase.from('mant_planes_estado').select('vehiculo_id, estado').then(({ data }) => {
      const e: Record<number, PlanEstado['estado']> = {}
      for (const p of (data ?? []) as { vehiculo_id: number; estado: PlanEstado['estado'] }[])
        if (!e[p.vehiculo_id] || PEOR.indexOf(p.estado) < PEOR.indexOf(e[p.vehiculo_id])) e[p.vehiculo_id] = p.estado
      setEstados(e)
    })
    supabase.from('mant_ordenes').select('vehiculo_id').neq('estado', 'cerrada').then(({ data }) => {
      const a: Record<number, number> = {}
      for (const o of data ?? []) a[o.vehiculo_id] = (a[o.vehiculo_id] ?? 0) + 1
      setAbiertas(a)
    })
  }
  useEffect(cargar, [verBajas]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <h1>Vehículos</h1>
      <p className="sub">Camiones de la flota, camionetas y autos, con el estado de su service.</p>
      <div className="bar">
        {puedeEditar && <>
          <button className="pri" onClick={() => setForm(form === 'nuevo' ? null : 'nuevo')}>Nuevo vehículo</button>
          <button onClick={() => setForm(form === 'flota' ? null : 'flota')}>Traer camiones de la flota</button>
        </>}
        <label className="small"><input type="checkbox" checked={verBajas} onChange={(e) => setVerBajas(e.target.checked)} /> Ver también los dados de baja</label>
      </div>
      <Aviso {...msg} />
      {form === 'nuevo' && <NuevoVehiculo listo={(id) => nav(`/mantenimiento/vehiculos/${id}`)} cancelar={() => setForm(null)} />}
      {form === 'flota' && <TraerFlota listo={(n) => { setForm(null); setMsg({ ok: `Se agregaron ${n} camiones. Entrá a cada uno para cargar su plan de service.` }); cargar() }} />}

      <div className="card mt tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !lista.length ? <p className="muted">Todavía no hay vehículos cargados.</p> : (
          <table>
            <thead><tr><th>Dominio</th><th>Tipo</th><th>Marca y modelo</th><th className="n">Km</th><th>Service</th><th className="n">Órdenes abiertas</th></tr></thead>
            <tbody>{lista.map((v) => (
              <tr key={v.id} className="fila" onClick={() => nav(`/mantenimiento/vehiculos/${v.id}`)}>
                <td><b>{v.dominio}</b>{!v.activo && <span className="pill"> de baja</span>}</td>
                <td>{TIPOS_VEHICULO[v.tipo]}{v.camion_id && <span className="small muted"> · flota</span>}</td>
                <td>{[v.marca, v.modelo, v.anio].filter(Boolean).join(' ') || <span className="muted">—</span>}</td>
                <td className="n">{km(v.km_actual)}<br /><span className="small muted">{v.km_fecha ? fd(v.km_fecha) : 'sin lecturas'}</span></td>
                <td>{estados[v.id] ? <PillEstado e={estados[v.id]} /> : <span className="small muted">sin plan</span>}</td>
                <td className="n">{abiertas[v.id] ?? ''}</td>
              </tr>))}
            </tbody>
          </table>)}
      </div>
    </>
  )
}

function NuevoVehiculo({ listo, cancelar }: { listo: (id: number) => void; cancelar: () => void }) {
  const [f, setF] = useState({ dominio: '', tipo: 'camioneta', marca: '', modelo: '', anio: '', combustible: 'gasoil', km: '' })
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function guardar(e: FormEvent) {
    e.preventDefault(); setError(null)
    const { data, error } = await supabase.from('mant_vehiculos').insert({
      dominio: f.dominio, tipo: f.tipo, marca: tx(f.marca), modelo: tx(f.modelo), anio: nu(f.anio), combustible: f.combustible,
    }).select('id').single()
    if (error) { setError(textoError(error.message)); return }
    const k = nu(f.km)
    if (k != null) await supabase.from('mant_lecturas').insert({ vehiculo_id: data.id, km: k, notas: 'Km al dar de alta' })
    listo(data.id)
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>Nuevo vehículo</h2>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Dominio (patente)<input required value={f.dominio} onChange={set('dominio')} placeholder="AB123CD" /></label>
        <label className="campo">Tipo<select value={f.tipo} onChange={set('tipo')}>{Object.entries(TIPOS_VEHICULO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="campo">Marca<input value={f.marca} onChange={set('marca')} /></label>
        <label className="campo">Modelo<input value={f.modelo} onChange={set('modelo')} /></label>
        <label className="campo">Año<input inputMode="numeric" value={f.anio} onChange={set('anio')} /></label>
        <label className="campo">Combustible<select value={f.combustible} onChange={set('combustible')}><option value="gasoil">Gasoil</option><option value="nafta">Nafta</option><option value="gnc">GNC</option><option value="otro">Otro</option></select></label>
        <label className="campo">Km actuales<input inputMode="numeric" value={f.km} onChange={set('km')} /><span className="ayuda">Lo que marca hoy el odómetro.</span></label>
      </div>
      <div className="bar"><button className="pri">Guardar</button><button type="button" onClick={cancelar}>Cancelar</button></div>
    </form>
  )
}

function TraerFlota({ listo }: { listo: (n: number) => void }) {
  const [camiones, setCamiones] = useState<CamionFlota[] | null>(null)
  const [elegidos, setElegidos] = useState<Set<number>>(new Set())
  const [filtro, setFiltro] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    Promise.all([
      supabase.from('camiones').select('id, patente, tipo, transportistas(nombre)').eq('activo', true).order('patente'),
      supabase.from('mant_vehiculos').select('camion_id, dominio'),
    ]).then(([c, v]) => {
      const ya = new Set((v.data ?? []).map((x) => x.camion_id))
      const dom = new Set((v.data ?? []).map((x) => x.dominio))
      setCamiones(((c.data ?? []) as unknown as CamionFlota[]).filter((x) => !ya.has(x.id) && !dom.has(x.patente.replace(/\s+/g, '').toUpperCase())))
    })
  }, [])
  const vis = (camiones ?? []).filter((c) => `${c.patente} ${c.transportistas?.nombre ?? ''}`.toLowerCase().includes(filtro.toLowerCase()))
  async function traer() {
    setError(null)
    const filas = (camiones ?? []).filter((c) => elegidos.has(c.id)).map((c) => ({ camion_id: c.id, dominio: c.patente, tipo: 'camion' }))
    const { error } = await supabase.from('mant_vehiculos').insert(filas)
    if (error) setError(textoError(error.message)); else listo(filas.length)
  }
  return (
    <div className="card stack mt">
      <h2>Traer camiones de la flota</h2>
      <p className="muted small">Son los camiones activos cargados en Altas → Camiones y choferes. Elegí los que mantiene Serco.</p>
      <Aviso error={error} />
      {camiones === null ? <p className="cargando">Cargando…</p> : !camiones.length ? <p className="muted">Todos los camiones activos ya están cargados.</p> : <>
        <div className="bar">
          <input placeholder="Buscar patente o transportista" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
          <button type="button" onClick={() => setElegidos(new Set(vis.map((c) => c.id)))}>Elegir los {vis.length} que se ven</button>
          <button type="button" onClick={() => setElegidos(new Set())}>Ninguno</button>
        </div>
        <div className="lista-flota">{vis.map((c) => (
          <label key={c.id}><input type="checkbox" checked={elegidos.has(c.id)} onChange={(e) => {
            const s = new Set(elegidos); if (e.target.checked) s.add(c.id); else s.delete(c.id); setElegidos(s)
          }} /> <b>{c.patente}</b> <span className="small muted">{[c.tipo, c.transportistas?.nombre].filter(Boolean).join(' · ')}</span></label>))}
        </div>
        <div><button className="pri" disabled={!elegidos.size} onClick={traer}>Agregar {elegidos.size || ''} camiones</button></div>
      </>}
    </div>
  )
}
