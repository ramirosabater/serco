import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { Aviso, avisarCambio, fd, SECTORES, textoError, tx, type Persona, type Vto } from './comun'

// Personal: todos los que trabajan en Serco (los choferes se traen de la flota), con lo que tienen vencido.
export default function SyhPersonal() {
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const [lista, setLista] = useState<Persona[] | null>(null)
  const [vencidos, setVencidos] = useState<Record<number, number>>({})
  const [form, setForm] = useState(false)
  const [buscar, setBuscar] = useState('')
  const [verBajas, setVerBajas] = useState(false)
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})

  const cargar = () => {
    let q = supabase.from('syh_personas').select('*').order('nombre')
    if (!verBajas) q = q.eq('activo', true)
    q.then(({ data }) => setLista((data ?? []) as Persona[]))
    supabase.from('syh_vencimientos').select('tipo, ref_id, estado').in('tipo', ['examen', 'capacitacion', 'epp']).in('estado', ['vencido', 'sin_cargar'])
      .then(({ data }) => { const m: Record<number, number> = {}; for (const v of (data ?? []) as Vto[]) m[v.ref_id] = (m[v.ref_id] ?? 0) + 1; setVencidos(m) })
  }
  useEffect(cargar, [verBajas]) // eslint-disable-line react-hooks/exhaustive-deps

  async function traerChoferes() {
    setMsg({})
    const { data: ch } = await supabase.from('choferes').select('id, nombre, dni, email').eq('activo', true)
    const ya = new Set((lista ?? []).map((p) => p.chofer_id))
    const nuevos = (ch ?? []).filter((c) => !ya.has(c.id)).map((c) => ({ nombre: c.nombre, dni: c.dni, email: c.email, chofer_id: c.id, sector: 'transporte', puesto: 'Chofer' }))
    if (!nuevos.length) { setMsg({ ok: 'Todos los choferes activos ya están en el personal.' }); return }
    const { error } = await supabase.from('syh_personas').insert(nuevos)
    if (error) setMsg({ error: textoError(error.message) }); else { setMsg({ ok: `Se agregaron ${nuevos.length} choferes.` }); cargar(); avisarCambio() }
  }
  const vis = (lista ?? []).filter((p) => `${p.nombre} ${p.dni ?? ''} ${p.puesto ?? ''}`.toLowerCase().includes(buscar.toLowerCase()))

  return (
    <>
      <h1>Personal</h1>
      <p className="sub">Cada persona con su EPP, capacitaciones, exámenes médicos y accidentes.</p>
      <Aviso {...msg} />
      <div className="bar">
        {puedeEditar && <><button className="pri" onClick={() => setForm(!form)}>Agregar una persona</button><button onClick={traerChoferes}>Traer los choferes de la flota</button></>}
        <input placeholder="Buscar nombre, DNI o puesto" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <label className="small"><input type="checkbox" checked={verBajas} onChange={(e) => setVerBajas(e.target.checked)} /> Ver también los que ya no están</label>
      </div>
      {form && <FormPersona p={null} listo={(id) => { setForm(false); if (id) nav(`/seguridad/personal/${id}`) }} />}
      <div className="card mt tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !vis.length ? <p className="muted">{lista.length ? 'Nadie con esa búsqueda.' : 'Todavía no hay personal cargado. Empezá trayendo los choferes de la flota.'}</p> : (
          <table><thead><tr><th>Nombre</th><th>Sector y puesto</th><th>DNI</th><th>Ingreso</th><th>Pendientes</th></tr></thead>
            <tbody>{vis.map((p) => (
              <tr key={p.id} className="fila" onClick={() => nav(`/seguridad/personal/${p.id}`)}>
                <td><b>{p.nombre}</b>{!p.activo && <span className="pill"> de baja</span>}</td>
                <td>{SECTORES[p.sector]}{p.puesto && <span className="small muted"> · {p.puesto}</span>}</td>
                <td className="nw">{p.dni ?? '—'}</td><td className="nw">{fd(p.fecha_ingreso)}</td>
                <td>{vencidos[p.id] ? <span className="pill bad">{vencidos[p.id]} vencidos o sin cargar</span> : <span className="pill ok">Al día</span>}</td>
              </tr>))}</tbody></table>)}
      </div>
    </>
  )
}

export function FormPersona({ p, listo }: { p: Persona | null; listo: (id?: number) => void }) {
  const [f, setF] = useState({ nombre: p?.nombre ?? '', dni: p?.dni ?? '', cuil: p?.cuil ?? '', puesto: p?.puesto ?? '', sector: p?.sector ?? 'planta', fecha_ingreso: p?.fecha_ingreso ?? '',
    telefono: p?.telefono ?? '', email: p?.email ?? '', talle_ropa: p?.talle_ropa ?? '', talle_calzado: p?.talle_calzado ?? '', notas: p?.notas ?? '', activo: p?.activo ?? true })
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function guardar(e: FormEvent) {
    e.preventDefault()
    const fila = { nombre: f.nombre.trim().toUpperCase(), dni: tx(f.dni), cuil: tx(f.cuil), puesto: tx(f.puesto), sector: f.sector, fecha_ingreso: f.fecha_ingreso || null,
      telefono: tx(f.telefono), email: tx(f.email), talle_ropa: tx(f.talle_ropa), talle_calzado: tx(f.talle_calzado), notas: tx(f.notas), activo: f.activo }
    const r = p ? await supabase.from('syh_personas').update(fila).eq('id', p.id).select('id').single() : await supabase.from('syh_personas').insert(fila).select('id').single()
    if (r.error) setError(textoError(r.error.message)); else { avisarCambio(); listo(r.data.id) }
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>{p ? `Datos de ${p.nombre}` : 'Persona nueva'}</h2>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Nombre y apellido<input required value={f.nombre} onChange={set('nombre')} /></label>
        <label className="campo">DNI<input value={f.dni} onChange={set('dni')} inputMode="numeric" /></label>
        <label className="campo">CUIL<input value={f.cuil} onChange={set('cuil')} /></label>
        <label className="campo">Sector<select value={f.sector} onChange={set('sector')}>{Object.entries(SECTORES).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
        <label className="campo">Puesto<input value={f.puesto} onChange={set('puesto')} placeholder="Operario de planta, chofer…" /></label>
        <label className="campo">Fecha de ingreso<input type="date" value={f.fecha_ingreso} onChange={set('fecha_ingreso')} /></label>
        <label className="campo">Teléfono<input value={f.telefono} onChange={set('telefono')} /></label>
        <label className="campo">Mail<input type="email" value={f.email} onChange={set('email')} /></label>
        <label className="campo">Talle de ropa<input value={f.talle_ropa} onChange={set('talle_ropa')} /></label>
        <label className="campo">Talle de calzado<input value={f.talle_calzado} onChange={set('talle_calzado')} /></label>
      </div>
      <label className="campo">Notas<input value={f.notas} onChange={set('notas')} /></label>
      {p && <label><input type="checkbox" checked={!f.activo} onChange={(e) => setF({ ...f, activo: !e.target.checked })} /> Ya no trabaja en Serco</label>}
      <div className="bar"><button className="pri">Guardar</button><button type="button" onClick={() => listo()}>Cancelar</button></div>
    </form>
  )
}
