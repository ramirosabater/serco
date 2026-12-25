import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { Aviso, avisarCambio, Escaneo, fd, hoyAR, nu, SECTORES, textoError, tx, usePersonas, type Persona } from './comun'

interface Tema { id: number; nombre: string; cada_meses: number | null; sectores: string[]; activo: boolean }
interface Cap { id: number; tema_id: number; fecha: string; dictante: string | null; horas: number | null; lugar: string | null; contenido: string | null; archivo: string | null
  syh_temas: { nombre: string } | null; syh_capacitacion_asistentes: { persona_id: number; aprobo: boolean | null }[] }

// Capacitaciones: cada una con su tema, quién la dio y quiénes asistieron. Los temas que se repiten
// (cada 12 meses, por ejemplo) y a qué sectores les corresponden marcan lo que vence en cada persona.
export default function SyhCapacitaciones() {
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const [lista, setLista] = useState<Cap[] | null>(null)
  const [temas, setTemas] = useState<Tema[]>([])
  const [nueva, setNueva] = useState(false)
  const [verTemas, setVerTemas] = useState(false)
  const [pendientes, setPendientes] = useState<{ tema: string; n: number }[]>([])
  const [ver, setVer] = useState(0)

  useEffect(() => {
    supabase.from('syh_capacitaciones').select('*, syh_temas(nombre), syh_capacitacion_asistentes(persona_id, aprobo)').order('fecha', { ascending: false }).limit(200)
      .then(({ data }) => setLista((data ?? []) as Cap[]))
    supabase.from('syh_temas').select('*').order('nombre').then(({ data }) => setTemas((data ?? []) as Tema[]))
    supabase.from('syh_vencimientos').select('detalle').eq('tipo', 'capacitacion').in('estado', ['vencido', 'sin_cargar', 'por_vencer']).then(({ data }) => {
      const m = new Map<string, number>(); for (const v of data ?? []) m.set(v.detalle, (m.get(v.detalle) ?? 0) + 1)
      setPendientes([...m].map(([tema, n]) => ({ tema, n })).sort((a, b) => b.n - a.n))
    })
  }, [ver])

  return (
    <>
      <h1>Capacitaciones</h1>
      <p className="sub">Registro de capacitaciones con su planilla de asistencia, y los temas que tiene que hacer cada sector.</p>
      <div className="bar">
        {puedeEditar && <button className="pri" onClick={() => setNueva(!nueva)}>Registrar una capacitación</button>}
        <button onClick={() => setVerTemas(!verTemas)}>{verTemas ? 'Cerrar los temas' : 'Temas y a quiénes les corresponden'}</button>
      </div>
      {nueva && <NuevaCapacitacion temas={temas.filter((t) => t.activo)} listo={(id) => { setNueva(false); setVer((v) => v + 1); avisarCambio(); if (id) nav(`/seguridad/capacitaciones/${id}`) }} />}
      {verTemas && <Temas temas={temas} puede={puedeEditar} listo={() => setVer((v) => v + 1)} />}
      <div className="grid c2 mt">
        <section className="card">
          <h2>Quiénes deben capacitaciones</h2>
          {!pendientes.length ? <p className="muted">Todos tienen al día las capacitaciones de su sector.</p> : (
            <div className="tw"><table className="compacta"><tbody>{pendientes.map((p) => (
              <tr key={p.tema}><td>{p.tema}</td><td className="n"><b>{p.n}</b> {p.n === 1 ? 'persona' : 'personas'}</td></tr>))}</tbody></table></div>)}
          <p className="small muted">Vencida, por vencer o nunca hecha. El detalle por persona está en el tablero y en cada ficha.</p>
        </section>
        <section className="card">
          <h2>Capacitaciones dadas</h2>
          {lista === null ? <p className="cargando">Cargando…</p> : !lista.length ? <p className="muted">Todavía no hay capacitaciones cargadas.</p> : (
            <div className="tw"><table className="compacta"><tbody>{lista.map((c) => (
              <tr key={c.id} className="fila" onClick={() => nav(`/seguridad/capacitaciones/${c.id}`)}>
                <td className="nw">{fd(c.fecha)}</td>
                <td><b>{c.syh_temas?.nombre}</b><br /><span className="small muted">{[c.dictante, c.horas && `${c.horas} h`].filter(Boolean).join(' · ')}</span></td>
                <td className="n nw">{c.syh_capacitacion_asistentes.length} asistentes{c.archivo ? '' : <><br /><span className="small muted">sin planilla escaneada</span></>}</td></tr>))}
            </tbody></table></div>)}
        </section>
      </div>
    </>
  )
}

function NuevaCapacitacion({ temas, listo }: { temas: Tema[]; listo: (id?: number) => void }) {
  const personas = usePersonas()
  const [f, setF] = useState({ tema_id: '', fecha: hoyAR(), dictante: '', horas: '', lugar: '', contenido: '' })
  const [asist, setAsist] = useState<Set<number>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const tema = temas.find((t) => String(t.id) === f.tema_id)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function guardar(e: FormEvent) {
    e.preventDefault(); setError(null)
    const { data, error } = await supabase.from('syh_capacitaciones').insert({ tema_id: Number(f.tema_id), fecha: f.fecha, dictante: tx(f.dictante), horas: nu(f.horas), lugar: tx(f.lugar), contenido: tx(f.contenido) }).select('id').single()
    if (error) { setError(textoError(error.message)); return }
    if (asist.size) {
      const { error: e2 } = await supabase.from('syh_capacitacion_asistentes').insert([...asist].map((p) => ({ capacitacion_id: data.id, persona_id: p, aprobo: true })))
      if (e2) { setError(textoError(e2.message)); return }
    }
    listo(data.id)
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>Capacitación nueva</h2>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Tema<select required value={f.tema_id} onChange={set('tema_id')}><option value="">Elegí el tema…</option>{temas.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label>
        <label className="campo">Fecha<input type="date" required value={f.fecha} onChange={set('fecha')} /></label>
        <label className="campo">Quién la dio<input value={f.dictante} onChange={set('dictante')} /></label>
        <label className="campo">Horas<input inputMode="decimal" value={f.horas} onChange={set('horas')} /></label>
        <label className="campo">Lugar<input value={f.lugar} onChange={set('lugar')} /></label>
      </div>
      <label className="campo">Contenido<textarea rows={2} value={f.contenido} onChange={set('contenido')} /></label>
      <AsistentesChips personas={personas} sel={asist} cambiar={setAsist} sugerir={tema?.sectores ?? []} />
      <div className="bar"><button className="pri">Guardar y ver la planilla</button><button type="button" onClick={() => listo()}>Cancelar</button></div>
    </form>
  )
}

function AsistentesChips({ personas, sel, cambiar, sugerir }: { personas: Persona[]; sel: Set<number>; cambiar: (s: Set<number>) => void; sugerir: string[] }) {
  const tog = (id: number) => { const n = new Set(sel); if (n.has(id)) n.delete(id); else n.add(id); cambiar(n) }
  return (
    <div className="campo"><span>Asistentes ({sel.size})</span>
      <div className="bar" style={{ margin: '4px 0' }}>
        {sugerir.length > 0 && <button type="button" className="small" onClick={() => cambiar(new Set([...sel, ...personas.filter((p) => sugerir.includes(p.sector)).map((p) => p.id)]))}>
          Marcar a todos los de {sugerir.map((s) => SECTORES[s].toLowerCase()).join(', ')}</button>}
        <button type="button" className="small" onClick={() => cambiar(new Set(personas.map((p) => p.id)))}>Todos</button>
        <button type="button" className="small" onClick={() => cambiar(new Set())}>Ninguno</button>
      </div>
      <div className="chips-personas">{personas.map((p) => (
        <label key={p.id} className={sel.has(p.id) ? 'on' : ''}><input type="checkbox" hidden checked={sel.has(p.id)} onChange={() => tog(p.id)} />{p.nombre}</label>))}</div>
    </div>)
}

function Temas({ temas, puede, listo }: { temas: Tema[]; puede: boolean; listo: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const [nuevo, setNuevo] = useState('')
  async function cambiar(t: Tema, c: Partial<Tema>) {
    const { error } = await supabase.from('syh_temas').update(c).eq('id', t.id)
    if (error) setError(textoError(error.message)); else { listo(); avisarCambio() }
  }
  async function agregar(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('syh_temas').insert({ nombre: nuevo.trim(), cada_meses: 12 })
    if (error) setError(textoError(error.message)); else { setNuevo(''); listo() }
  }
  return (
    <section className="card mt">
      <h2>Temas</h2>
      <p className="small muted">Cada cuánto se repite y a qué sectores les corresponde. Si a un sector le corresponde, cada persona de ese sector lo tiene que tener al día.</p>
      <Aviso error={error} />
      <div className="tw"><table className="compacta"><thead><tr><th>Tema</th><th>Cada (meses)</th>{Object.values(SECTORES).map((s) => <th key={s}>{s}</th>)}<th></th></tr></thead>
        <tbody>{temas.map((t) => (
          <tr key={t.id}><td>{t.nombre}{!t.activo && <span className="pill"> de baja</span>}</td>
            <td><input style={{ width: 70 }} inputMode="numeric" defaultValue={t.cada_meses ?? ''} disabled={!puede} aria-label={`Cada cuántos meses: ${t.nombre}`}
              onBlur={(e) => { const v = Number(e.target.value) || null; if (v !== t.cada_meses) cambiar(t, { cada_meses: v }) }} /></td>
            {Object.keys(SECTORES).map((s) => <td key={s}><input type="checkbox" disabled={!puede} checked={t.sectores.includes(s)} aria-label={`${t.nombre}: ${SECTORES[s]}`}
              onChange={(e) => cambiar(t, { sectores: e.target.checked ? [...t.sectores, s] : t.sectores.filter((x) => x !== s) })} /></td>)}
            <td className="n">{puede && <button className="link small" onClick={() => cambiar(t, { activo: !t.activo })}>{t.activo ? 'Dar de baja' : 'Reactivar'}</button>}</td></tr>))}
        </tbody></table></div>
      {puede && <form className="bar mt" onSubmit={agregar}><input required placeholder="Tema nuevo" value={nuevo} onChange={(e) => setNuevo(e.target.value)} /><button className="small">Agregar</button></form>}
    </section>)
}

/** Una capacitación: datos, asistentes y la planilla de asistencia para imprimir y firmar */
export function SyhCapacitacion() {
  const { id } = useParams()
  const { puedeEditar } = useAuth()
  const personas = usePersonas(false)
  const [c, setC] = useState<Cap | null | undefined>(undefined)
  const [editarAsist, setEditarAsist] = useState(false)
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [ver, setVer] = useState(0)
  useEffect(() => {
    supabase.from('syh_capacitaciones').select('*, syh_temas(nombre), syh_capacitacion_asistentes(persona_id, aprobo)').eq('id', Number(id)).maybeSingle()
      .then(({ data }) => { setC(data as Cap | null); setSel(new Set((data?.syh_capacitacion_asistentes ?? []).map((a: { persona_id: number }) => a.persona_id))) })
  }, [id, ver])
  if (c === undefined) return <p className="cargando">Cargando…</p>
  if (c === null) return <p>No existe esa capacitación. <Link to="/seguridad/capacitaciones">Volver</Link></p>
  const asistentes = c.syh_capacitacion_asistentes.map((a) => ({ ...a, p: personas.find((p) => p.id === a.persona_id) })).sort((a, b) => String(a.p?.nombre).localeCompare(String(b.p?.nombre)))

  async function guardarAsist() {
    const ya = new Set(c!.syh_capacitacion_asistentes.map((a) => a.persona_id))
    const sacar = [...ya].filter((x) => !sel.has(x)), poner = [...sel].filter((x) => !ya.has(x))
    if (sacar.length) { const { error } = await supabase.from('syh_capacitacion_asistentes').delete().eq('capacitacion_id', c!.id).in('persona_id', sacar); if (error) { setError(textoError(error.message)); return } }
    if (poner.length) { const { error } = await supabase.from('syh_capacitacion_asistentes').insert(poner.map((p) => ({ capacitacion_id: c!.id, persona_id: p, aprobo: true }))); if (error) { setError(textoError(error.message)); return } }
    setEditarAsist(false); setVer((v) => v + 1); avisarCambio()
  }
  async function aprobo(pid: number, v: boolean) {
    await supabase.from('syh_capacitacion_asistentes').update({ aprobo: v }).eq('capacitacion_id', c!.id).eq('persona_id', pid); setVer((x) => x + 1); avisarCambio()
  }
  async function planilla(ruta: string | null) {
    const { error } = await supabase.from('syh_capacitaciones').update({ archivo: ruta }).eq('id', c!.id); if (error) setError(textoError(error.message)); else setVer((v) => v + 1)
  }

  return (
    <>
      <p className="small no-imprimir"><Link to="/seguridad/capacitaciones">← Capacitaciones</Link></p>
      <div className="no-imprimir">
        <h1>{c.syh_temas?.nombre}</h1>
        <p className="sub">{fd(c.fecha)}{c.dictante ? ` · ${c.dictante}` : ''}{c.horas ? ` · ${c.horas} h` : ''}{c.lugar ? ` · ${c.lugar}` : ''}</p>
        <Aviso error={error} />
        <div className="bar">
          <button className="pri" onClick={() => window.print()}>Imprimir la planilla de asistencia</button>
          {puedeEditar && <button onClick={() => setEditarAsist(!editarAsist)}>Cambiar asistentes</button>}
        </div>
        {puedeEditar && <div className="card mt"><Escaneo valor={c.archivo} carpeta="capacitaciones" cambiar={planilla} etiqueta="Planilla firmada escaneada" /></div>}
        {editarAsist && <div className="card stack mt"><AsistentesChips personas={personas.filter((p) => p.activo || sel.has(p.id))} sel={sel} cambiar={setSel} sugerir={[]} />
          <div className="bar"><button className="pri" onClick={guardarAsist}>Guardar</button><button onClick={() => setEditarAsist(false)}>Cancelar</button></div></div>}
      </div>
      <div className="factura planilla-asistencia mt">
        <div className="f-cab" style={{ gridTemplateColumns: '1fr' }}><div className="f-datos" style={{ textAlign: 'center' }}>
          <b className="f-titulo">REGISTRO DE CAPACITACIÓN</b><span>Serco Ambiental S.A.</span></div></div>
        <div className="f-cliente">
          <span>Tema: <b>{c.syh_temas?.nombre}</b></span><span>Fecha: <b>{fd(c.fecha)}</b></span>
          <span>Capacitador: <b>{c.dictante ?? ''}</b></span><span>Duración: <b>{c.horas ? `${c.horas} h` : ''}</b></span>
          {c.contenido && <span style={{ flexBasis: '100%' }}>Contenido: <b>{c.contenido}</b></span>}
        </div>
        <table className="f-items">
          <thead><tr><th>#</th><th>Apellido y nombre</th><th>DNI</th><th>Puesto</th><th className="no-imprimir">Aprobó</th><th>Firma</th></tr></thead>
          <tbody>{asistentes.map((a, k) => (
            <tr key={a.persona_id} style={{ height: '10mm' }}><td>{k + 1}</td><td>{a.p?.nombre}</td><td>{a.p?.dni ?? ''}</td><td>{a.p?.puesto ?? (a.p ? SECTORES[a.p.sector] : '')}</td>
              <td className="no-imprimir">{puedeEditar ? <input type="checkbox" checked={a.aprobo !== false} onChange={(e) => aprobo(a.persona_id, e.target.checked)} aria-label="Aprobó" /> : a.aprobo === false ? 'No' : 'Sí'}</td><td style={{ width: '45mm' }}></td></tr>))}
            {Array.from({ length: Math.max(0, 5 - asistentes.length) }, (_, k) => <tr key={`v${k}`} style={{ height: '10mm' }}><td>{asistentes.length + k + 1}</td><td></td><td></td><td></td><td className="no-imprimir"></td><td></td></tr>)}
          </tbody>
        </table>
        <div className="recibo-firma"><span>Firma del capacitador</span></div>
      </div>
    </>
  )
}
