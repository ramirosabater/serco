import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { Aviso, avisarCambio, Escaneo, EST_ACC, fd, GRAVEDAD, hoyAR, Pill, textoError, TIPOS_ACC, tx, usePersonas } from './comun'

interface Acc {
  id: number; fecha: string; hora: string | null; tipo: string; persona_id: number | null; lugar: string | null; camion_id: number | null; manifiesto_id: number | null
  descripcion: string; gravedad: string | null; lesion: string | null; parte_cuerpo: string | null; denuncia_art: boolean; nro_siniestro: string | null; dias_perdidos: number | null
  fecha_alta: string | null; avisos: string | null; causas: string | null; acciones: string | null; responsable: string | null; plazo: string | null; acciones_cumplidas: boolean
  estado: string; archivo: string | null; syh_personas?: { nombre: string } | null; camiones?: { patente: string } | null
}

// Accidentes, incidentes, casi accidentes y derrames: el registro, la investigación y las acciones para que no se repita.
export default function SyhAccidentes() {
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const [lista, setLista] = useState<Acc[] | null>(null)
  const [anio, setAnio] = useState(String(new Date().getFullYear()))
  useEffect(() => {
    supabase.from('syh_accidentes').select('*, syh_personas(nombre), camiones(patente)').gte('fecha', `${anio}-01-01`).lte('fecha', `${anio}-12-31`).order('fecha', { ascending: false })
      .then(({ data }) => setLista((data ?? []) as Acc[]))
  }, [anio])
  const l = lista ?? []
  const conBaja = l.filter((a) => ['accidente', 'in_itinere', 'enfermedad_profesional'].includes(a.tipo))
  const dias = conBaja.reduce((s, a) => s + (a.dias_perdidos ?? 0), 0)
  return (
    <>
      <h1>Accidentes e incidentes</h1>
      <p className="sub">Todo lo que pasó (con lesión o sin ella), su investigación y las acciones correctivas.</p>
      <div className="bar">
        {puedeEditar && <Link to="/seguridad/accidentes/nuevo"><button className="pri">Registrar un accidente o incidente</button></Link>}
        <label className="small">Año <select value={anio} onChange={(e) => setAnio(e.target.value)}>{Array.from({ length: 6 }, (_, i) => String(new Date().getFullYear() - i)).map((a) => <option key={a}>{a}</option>)}</select></label>
      </div>
      <div className="grid k4">
        <div className="card kpi"><div className="v">{conBaja.length}</div><div className="l">accidentes en {anio}</div></div>
        <div className="card kpi"><div className="v">{dias}</div><div className="l">días perdidos</div></div>
        <div className="card kpi"><div className="v">{l.filter((a) => ['incidente', 'casi_accidente'].includes(a.tipo)).length}</div><div className="l">incidentes y casi accidentes</div></div>
        <div className="card kpi"><div className="v">{l.filter((a) => ['derrame', 'incendio'].includes(a.tipo)).length}</div><div className="l">derrames e incendios</div></div>
      </div>
      <div className="card mt tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !l.length ? <p className="muted">No hay nada registrado en {anio}.</p> : (
          <table><thead><tr><th>Fecha</th><th>Qué pasó</th><th>Persona</th><th>Gravedad</th><th>Acciones</th><th>Estado</th></tr></thead>
            <tbody>{l.map((a) => (
              <tr key={a.id} className="fila" onClick={() => nav(`/seguridad/accidentes/${a.id}`)}>
                <td className="nw">{fd(a.fecha)}<br /><span className="small muted">{TIPOS_ACC[a.tipo]}</span></td>
                <td>{a.descripcion}{(a.lugar || a.camiones) && <><br /><span className="small muted">{[a.lugar, a.camiones?.patente].filter(Boolean).join(' · ')}</span></>}</td>
                <td>{a.syh_personas?.nombre ?? '—'}</td>
                <td className="nw">{a.gravedad ? GRAVEDAD[a.gravedad] : '—'}{a.dias_perdidos ? <><br /><span className="small muted">{a.dias_perdidos} días</span></> : null}</td>
                <td className="small">{a.acciones ? (a.acciones_cumplidas ? <span className="pill ok">Cumplidas</span> : <>{a.plazo ? `Plazo ${fd(a.plazo)}` : 'Pendientes'}</>) : <span className="muted">Sin definir</span>}</td>
                <td><Pill e={a.estado} mapa={EST_ACC} /></td></tr>))}
            </tbody></table>)}
      </div>
    </>
  )
}

export function SyhAccidente() {
  const { id } = useParams()
  const nuevo = id === 'nuevo'
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const personas = usePersonas(false)
  const [camiones, setCamiones] = useState<{ id: number; patente: string }[]>([])
  const [a, setA] = useState<Partial<Acc> | null>(nuevo ? { fecha: hoyAR(), tipo: 'incidente', estado: 'abierto', denuncia_art: false, acciones_cumplidas: false } : null)
  const [manif, setManif] = useState('')
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})

  useEffect(() => {
    supabase.from('camiones').select('id, patente').eq('activo', true).order('patente').then(({ data }) => setCamiones(data ?? []))
    if (!nuevo) supabase.from('syh_accidentes').select('*').eq('id', Number(id)).maybeSingle().then(({ data }) => {
      setA(data as Acc | null)
      if (data?.manifiesto_id) supabase.from('manifiestos').select('numero').eq('id', data.manifiesto_id).maybeSingle().then(({ data: m }) => setManif(m?.numero ?? ''))
    })
  }, [id, nuevo])
  if (!a) return <p className="cargando">Cargando…</p>
  const set = (k: keyof Acc) => (e: { target: { value: string } }) => setA({ ...a, [k]: e.target.value })
  const lesion = ['accidente', 'in_itinere', 'enfermedad_profesional'].includes(a.tipo ?? '')

  async function guardar(e: FormEvent) {
    e.preventDefault(); setMsg({})
    let manifiesto_id: number | null = null
    if (manif.trim()) {
      const { data } = await supabase.from('manifiestos').select('id').eq('numero', manif.replace(/\D/g, '')).maybeSingle()
      if (!data) { setMsg({ error: `No existe el manifiesto ${manif}.` }); return }
      manifiesto_id = data.id
    }
    const fila = {
      fecha: a!.fecha, hora: a!.hora || null, tipo: a!.tipo, persona_id: a!.persona_id ? Number(a!.persona_id) : null, lugar: tx(a!.lugar ?? ''), camion_id: a!.camion_id ? Number(a!.camion_id) : null,
      manifiesto_id, descripcion: (a!.descripcion ?? '').trim(), gravedad: a!.gravedad || null, lesion: tx(a!.lesion ?? ''), parte_cuerpo: tx(a!.parte_cuerpo ?? ''),
      denuncia_art: !!a!.denuncia_art, nro_siniestro: tx(a!.nro_siniestro ?? ''), dias_perdidos: a!.dias_perdidos ? Number(a!.dias_perdidos) : null, fecha_alta: a!.fecha_alta || null,
      avisos: tx(a!.avisos ?? ''), causas: tx(a!.causas ?? ''), acciones: tx(a!.acciones ?? ''), responsable: tx(a!.responsable ?? ''), plazo: a!.plazo || null,
      acciones_cumplidas: !!a!.acciones_cumplidas, estado: a!.estado, archivo: a!.archivo ?? null,
    }
    const r = nuevo ? await supabase.from('syh_accidentes').insert(fila).select('id').single() : await supabase.from('syh_accidentes').update(fila).eq('id', a!.id!).select('id').single()
    if (r.error) { setMsg({ error: textoError(r.error.message) }); return }
    avisarCambio()
    if (nuevo) nav(`/seguridad/accidentes/${r.data.id}`, { replace: true }); else setMsg({ ok: 'Guardado.' })
  }

  return (
    <form className="stack" onSubmit={guardar}>
      <p className="small"><Link to="/seguridad/accidentes">← Accidentes e incidentes</Link></p>
      <h1>{nuevo ? 'Registrar un accidente o incidente' : `${TIPOS_ACC[a.tipo ?? '']} del ${fd(a.fecha)}`}</h1>
      <Aviso {...msg} />
      <fieldset disabled={!puedeEditar} className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <section className="card stack">
          <h2>Qué pasó</h2>
          <div className="campos">
            <label className="campo">Tipo<select value={a.tipo} onChange={set('tipo')}>{Object.entries(TIPOS_ACC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="campo">Fecha<input type="date" required value={a.fecha ?? ''} onChange={set('fecha')} /></label>
            <label className="campo">Hora<input type="time" value={a.hora?.slice(0, 5) ?? ''} onChange={set('hora')} /></label>
            <label className="campo">Persona<select value={a.persona_id ?? ''} onChange={set('persona_id')}><option value="">Nadie / no corresponde</option>{personas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
            <label className="campo">Lugar<input value={a.lugar ?? ''} onChange={set('lugar')} placeholder="Planta, depósito, ruta 3 km…" /></label>
            <label className="campo">Camión<select value={a.camion_id ?? ''} onChange={set('camion_id')}><option value="">—</option>{camiones.map((c) => <option key={c.id} value={c.id}>{c.patente}</option>)}</select></label>
            {['derrame', 'incendio', 'incidente'].includes(a.tipo ?? '') && <label className="campo">Manifiesto (si fue con una carga)<input value={manif} onChange={(e) => setManif(e.target.value)} inputMode="numeric" /></label>}
          </div>
          <label className="campo">Descripción<textarea rows={3} required value={a.descripcion ?? ''} onChange={set('descripcion')} /></label>
          <label className="campo">A quién se avisó<input value={a.avisos ?? ''} onChange={set('avisos')} placeholder="ART, autoridad ambiental, bomberos, cliente, operador…" /></label>
        </section>
        <section className="card stack">
          <h2>Lesión y ART</h2>
          <div className="campos">
            <label className="campo">Gravedad<select value={a.gravedad ?? ''} onChange={set('gravedad')}><option value="">—</option>{Object.entries(GRAVEDAD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            {lesion && <>
              <label className="campo">Lesión<input value={a.lesion ?? ''} onChange={set('lesion')} placeholder="Corte, quemadura, esguince…" /></label>
              <label className="campo">Parte del cuerpo<input value={a.parte_cuerpo ?? ''} onChange={set('parte_cuerpo')} /></label>
              <label className="campo">Nº de siniestro de la ART<input value={a.nro_siniestro ?? ''} onChange={set('nro_siniestro')} /></label>
              <label className="campo">Días perdidos<input inputMode="numeric" value={a.dias_perdidos ?? ''} onChange={set('dias_perdidos')} /></label>
              <label className="campo">Alta médica<input type="date" value={a.fecha_alta ?? ''} onChange={set('fecha_alta')} /></label>
            </>}
          </div>
          {lesion && <label><input type="checkbox" checked={!!a.denuncia_art} onChange={(e) => setA({ ...a, denuncia_art: e.target.checked })} /> Se hizo la denuncia a la ART</label>}
        </section>
        <section className="card stack">
          <h2>Investigación y acciones</h2>
          <label className="campo">Por qué pasó (causas)<textarea rows={3} value={a.causas ?? ''} onChange={set('causas')} /></label>
          <label className="campo">Qué se va a hacer para que no vuelva a pasar<textarea rows={3} value={a.acciones ?? ''} onChange={set('acciones')} /></label>
          <div className="campos">
            <label className="campo">Responsable<input value={a.responsable ?? ''} onChange={set('responsable')} /></label>
            <label className="campo">Plazo<input type="date" value={a.plazo ?? ''} onChange={set('plazo')} /></label>
            <label className="campo">Estado<select value={a.estado} onChange={set('estado')}>{Object.entries(EST_ACC).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}</select></label>
          </div>
          <label><input type="checkbox" checked={!!a.acciones_cumplidas} onChange={(e) => setA({ ...a, acciones_cumplidas: e.target.checked })} /> Las acciones ya se cumplieron</label>
          <Escaneo valor={a.archivo ?? null} carpeta="accidentes" cambiar={(r) => setA({ ...a, archivo: r })} etiqueta="Denuncia, informe o fotos (PDF o imagen)" />
        </section>
      </fieldset>
      {puedeEditar && <div className="bar"><button className="pri">Guardar</button></div>}
    </form>
  )
}
