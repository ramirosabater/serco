import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { abrirArchivo } from '../../lib/archivos'
import { supabase } from '../../lib/supabase'
import { Aviso, avisarCambio, Escaneo, estadoFecha, fd, hoyAR, Pill, PillVto, RESULTADO, textoError, TIPOS_EXAMEN, TIPOS_SEGURO, tx, usePersonas } from './comun'

interface Exa { id: number; persona_id: number; tipo: string; fecha: string; resultado: string; restricciones: string | null; vence: string | null; prestador: string | null; archivo: string | null; syh_personas: { nombre: string; activo: boolean } | null }
interface Seguro { id: number; tipo: string; aseguradora: string; poliza: string | null; desde: string | null; vence: string | null; archivo: string | null; notas: string | null; activo: boolean }

// Exámenes médicos (aptos) de cada persona y los seguros de la empresa (ART, vida obligatorio, responsabilidad civil…).
export default function SyhSalud() {
  const { puedeEditar } = useAuth()
  const [exa, setExa] = useState<Exa[] | null>(null)
  const [seguros, setSeguros] = useState<Seguro[]>([])
  const [nuevoExa, setNuevoExa] = useState(false)
  const [formSeg, setFormSeg] = useState<Seguro | 'nuevo' | null>(null)
  const [error, setError] = useState('')
  const [ver, setVer] = useState(0)
  useEffect(() => {
    supabase.from('syh_examenes').select('*, syh_personas(nombre, activo)').order('fecha', { ascending: false }).limit(500).then(({ data }) => setExa((data ?? []) as Exa[]))
    supabase.from('syh_seguros').select('*').order('activo', { ascending: false }).order('vence').then(({ data }) => setSeguros((data ?? []) as Seguro[]))
  }, [ver])
  // El último examen de cada persona activa
  const ultimos = (() => { const vistos = new Set<number>(); return (exa ?? []).filter((e) => e.syh_personas?.activo && !vistos.has(e.persona_id) && vistos.add(e.persona_id)) })()
    .sort((a, b) => String(a.vence ?? '9').localeCompare(String(b.vence ?? '9')))
  return (
    <>
      <h1>Salud y ART</h1>
      <p className="sub">El último examen médico de cada persona, con su vencimiento, y las pólizas de la empresa.</p>
      {error && <div className="aviso bad">{error}</div>}
      <section className="card">
        <div className="bar" style={{ justifyContent: 'space-between', margin: 0 }}>
          <h2 style={{ margin: 0 }}>Seguros</h2>
          {puedeEditar && <button className="small" onClick={() => setFormSeg(formSeg ? null : 'nuevo')}>Agregar una póliza</button>}
        </div>
        {formSeg && <FormSeguro s={formSeg === 'nuevo' ? null : formSeg} listo={() => { setFormSeg(null); setVer((v) => v + 1); avisarCambio() }} />}
        {!seguros.length ? <p className="muted">Cargá la póliza de la ART y los demás seguros para que avise antes de que venzan.</p> : (
          <div className="tw"><table className="compacta"><tbody>{seguros.map((s) => (
            <tr key={s.id} className={s.activo ? '' : 'apagada'}>
              <td><b>{TIPOS_SEGURO[s.tipo]}</b><br /><span className="small muted">{s.aseguradora}{s.poliza ? ` · póliza ${s.poliza}` : ''}</span></td>
              <td className="nw">{s.vence ? <>vence {fd(s.vence)} {s.activo && <PillVto v={estadoFecha(s.vence)} />}</> : '—'}</td>
              <td className="n nw">{s.archivo && <button className="link small" onClick={() => abrirArchivo(s.archivo, setError)}>Ver</button>}{puedeEditar && <> <button className="link small" onClick={() => setFormSeg(s)}>Editar</button></>}</td></tr>))}
          </tbody></table></div>)}
      </section>
      <section className="card mt">
        <div className="bar" style={{ justifyContent: 'space-between', margin: 0 }}>
          <h2 style={{ margin: 0 }}>Exámenes médicos</h2>
          {puedeEditar && <button className="small" onClick={() => setNuevoExa(!nuevoExa)}>Cargar un examen</button>}
        </div>
        {nuevoExa && <FormExamen persona={null} listo={() => { setNuevoExa(false); setVer((v) => v + 1) }} />}
        {exa === null ? <p className="cargando">Cargando…</p> : !ultimos.length ? <p className="muted">No hay exámenes cargados.</p> : (
          <div className="tw"><table className="compacta"><thead><tr><th>Persona</th><th>Último examen</th><th>Resultado</th><th>Vence</th><th></th></tr></thead>
            <tbody>{ultimos.map((e) => (
              <tr key={e.id}><td><Link to={`/seguridad/personal/${e.persona_id}`}><b>{e.syh_personas?.nombre}</b></Link></td>
                <td className="nw">{fd(e.fecha)}<br /><span className="small muted">{TIPOS_EXAMEN[e.tipo]}{e.prestador ? ` · ${e.prestador}` : ''}</span></td>
                <td><Pill e={e.resultado} mapa={RESULTADO} />{e.restricciones && <><br /><span className="small">{e.restricciones}</span></>}</td>
                <td className="nw">{e.vence ? <>{fd(e.vence)} <PillVto v={estadoFecha(e.vence)} /></> : '—'}</td>
                <td className="n">{e.archivo && <button className="link small" onClick={() => abrirArchivo(e.archivo, setError)}>Ver</button>}</td></tr>))}
            </tbody></table></div>)}
        <p className="small muted">Los que no tienen ningún examen aparecen en el tablero como “sin examen médico cargado”.</p>
      </section>
    </>
  )
}

export function FormExamen({ persona, listo }: { persona: number | null; listo: () => void }) {
  const personas = usePersonas()
  const [f, setF] = useState({ persona_id: persona ? String(persona) : '', tipo: 'periodico', fecha: hoyAR(), resultado: 'apto', restricciones: '', vence: '', prestador: '' })
  const [archivo, setArchivo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  // Por defecto vence al año
  useEffect(() => { if (f.fecha && !f.vence) { const d = new Date(f.fecha + 'T12:00:00Z'); d.setUTCFullYear(d.getUTCFullYear() + 1); setF((x) => ({ ...x, vence: d.toISOString().slice(0, 10) })) } }, [f.fecha]) // eslint-disable-line react-hooks/exhaustive-deps
  async function guardar(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('syh_examenes').insert({ persona_id: Number(f.persona_id), tipo: f.tipo, fecha: f.fecha, resultado: f.resultado, restricciones: tx(f.restricciones),
      vence: f.vence || null, prestador: tx(f.prestador), archivo })
    if (error) setError(textoError(error.message)); else { avisarCambio(); listo() }
  }
  return (
    <form className="sub-form stack" onSubmit={guardar}>
      <Aviso error={error} />
      <div className="campos">
        {!persona && <label className="campo">Persona<select required value={f.persona_id} onChange={set('persona_id')}><option value="">Elegí…</option>{personas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>}
        <label className="campo">Tipo<select value={f.tipo} onChange={set('tipo')}>{Object.entries(TIPOS_EXAMEN).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
        <label className="campo">Fecha<input type="date" required value={f.fecha} onChange={set('fecha')} /></label>
        <label className="campo">Resultado<select value={f.resultado} onChange={set('resultado')}>{Object.entries(RESULTADO).map(([a, b]) => <option key={a} value={a}>{b[1]}</option>)}</select></label>
        <label className="campo">Vence<input type="date" value={f.vence} onChange={set('vence')} /></label>
        <label className="campo">Prestador<input value={f.prestador} onChange={set('prestador')} /></label>
      </div>
      {f.resultado === 'apto_restricciones' && <label className="campo">Restricciones<input value={f.restricciones} onChange={set('restricciones')} /></label>}
      <Escaneo valor={archivo} carpeta="examenes" cambiar={setArchivo} etiqueta="Apto escaneado" />
      <div className="bar"><button className="pri">Guardar</button><button type="button" onClick={listo}>Cancelar</button></div>
    </form>
  )
}

function FormSeguro({ s, listo }: { s: Seguro | null; listo: () => void }) {
  const [f, setF] = useState({ tipo: s?.tipo ?? 'art', aseguradora: s?.aseguradora ?? '', poliza: s?.poliza ?? '', desde: s?.desde ?? '', vence: s?.vence ?? '', notas: s?.notas ?? '', activo: s?.activo ?? true })
  const [archivo, setArchivo] = useState<string | null>(s?.archivo ?? null)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function guardar(e: FormEvent) {
    e.preventDefault()
    const fila = { tipo: f.tipo, aseguradora: f.aseguradora.trim(), poliza: tx(f.poliza), desde: f.desde || null, vence: f.vence || null, notas: tx(f.notas), activo: f.activo, archivo }
    const { error } = s ? await supabase.from('syh_seguros').update(fila).eq('id', s.id) : await supabase.from('syh_seguros').insert(fila)
    if (error) setError(textoError(error.message)); else listo()
  }
  return (
    <form className="sub-form stack" onSubmit={guardar}>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Seguro<select value={f.tipo} onChange={set('tipo')}>{Object.entries(TIPOS_SEGURO).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
        <label className="campo">Aseguradora<input required value={f.aseguradora} onChange={set('aseguradora')} /></label>
        <label className="campo">Póliza o contrato<input value={f.poliza} onChange={set('poliza')} /></label>
        <label className="campo">Desde<input type="date" value={f.desde} onChange={set('desde')} /></label>
        <label className="campo">Vence<input type="date" value={f.vence} onChange={set('vence')} /></label>
      </div>
      <label className="campo">Notas<input value={f.notas} onChange={set('notas')} /></label>
      <Escaneo valor={archivo} carpeta="seguros" cambiar={setArchivo} etiqueta="Póliza o certificado de cobertura" />
      {s && <label><input type="checkbox" checked={!f.activo} onChange={(e) => setF({ ...f, activo: !e.target.checked })} /> Ya no está vigente (reemplazada)</label>}
      <div className="bar"><button className="pri">Guardar</button><button type="button" onClick={listo}>Cancelar</button></div>
    </form>
  )
}
