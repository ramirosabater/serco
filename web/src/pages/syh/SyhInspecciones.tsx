import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { Aviso, avisarCambio, Escaneo, fd, hoyAR, textoError, tx } from './comun'

interface Checklist { id: number; nombre: string; para: string; items: string[]; activo: boolean }
interface Insp { id: number; checklist_id: number | null; titulo: string; fecha: string; lugar: string | null; camion_id: number | null; inspector: string | null; observaciones: string | null; archivo: string | null
  camiones?: { patente: string } | null; syh_inspeccion_items?: { estado: string; resuelto: boolean }[] }
interface Item { id?: number; orden: number; item: string; estado: 'ok' | 'mal' | 'na'; observacion: string; accion: string; plazo: string; resuelto: boolean; resuelto_fecha?: string | null }
interface Hallazgo { id: number; item: string; accion: string | null; plazo: string | null; inspeccion_id: number; syh_inspecciones: { titulo: string; fecha: string; camiones: { patente: string } | null } | null }

// Inspecciones con lista de control (planta, depósito, camiones). Lo que está mal queda como hallazgo hasta que se resuelve.
export default function SyhInspecciones() {
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const [lista, setLista] = useState<Insp[] | null>(null)
  const [hallazgos, setHallazgos] = useState<Hallazgo[]>([])
  const [checklists, setChecklists] = useState<Checklist[]>([])
  const [editarListas, setEditarListas] = useState(false)
  const [ver, setVer] = useState(0)
  useEffect(() => {
    supabase.from('syh_inspecciones').select('*, camiones(patente), syh_inspeccion_items(estado, resuelto)').order('fecha', { ascending: false }).limit(100).then(({ data }) => setLista((data ?? []) as Insp[]))
    supabase.from('syh_inspeccion_items').select('id, item, accion, plazo, inspeccion_id, syh_inspecciones(titulo, fecha, camiones(patente))').eq('estado', 'mal').eq('resuelto', false).order('plazo', { nullsFirst: false })
      .then(({ data }) => setHallazgos((data ?? []) as unknown as Hallazgo[]))
    supabase.from('syh_checklists').select('*').order('nombre').then(({ data }) => setChecklists((data ?? []) as Checklist[]))
  }, [ver])
  return (
    <>
      <h1>Inspecciones</h1>
      <p className="sub">Recorridas de planta, del depósito y de los camiones con su lista de control. Lo que está mal queda pendiente hasta resolverlo.</p>
      <div className="bar">
        {puedeEditar && checklists.filter((c) => c.activo).map((c) => <Link key={c.id} to={`/seguridad/inspecciones/nueva?lista=${c.id}`}><button className="pri">{c.nombre}</button></Link>)}
        {puedeEditar && <button onClick={() => setEditarListas(!editarListas)}>{editarListas ? 'Cerrar las listas' : 'Listas de control'}</button>}
      </div>
      {editarListas && <Listas checklists={checklists} listo={() => setVer((v) => v + 1)} />}
      <div className="grid c2 mt">
        <section className="card">
          <h2>Hallazgos sin resolver</h2>
          {!hallazgos.length ? <p className="muted">No hay hallazgos pendientes.</p> : (
            <div className="tw"><table className="compacta"><tbody>{hallazgos.map((h) => (
              <tr key={h.id} className="fila" onClick={() => nav(`/seguridad/inspecciones/${h.inspeccion_id}`)}>
                <td><b>{h.item}</b>{h.accion && <><br /><span className="small">{h.accion}</span></>}<br /><span className="small muted">{h.syh_inspecciones?.titulo}{h.syh_inspecciones?.camiones ? ` ${h.syh_inspecciones.camiones.patente}` : ''} · {fd(h.syh_inspecciones?.fecha)}</span></td>
                <td className="nw">{h.plazo ? (h.plazo < hoyAR() ? <span className="pill bad">venció {fd(h.plazo)}</span> : `plazo ${fd(h.plazo)}`) : ''}</td></tr>))}</tbody></table></div>)}
        </section>
        <section className="card">
          <h2>Inspecciones hechas</h2>
          {lista === null ? <p className="cargando">Cargando…</p> : !lista.length ? <p className="muted">Todavía no hay inspecciones.</p> : (
            <div className="tw"><table className="compacta"><tbody>{lista.map((i) => {
              const mal = (i.syh_inspeccion_items ?? []).filter((x) => x.estado === 'mal'), abiertos = mal.filter((x) => !x.resuelto).length
              return (
                <tr key={i.id} className="fila" onClick={() => nav(`/seguridad/inspecciones/${i.id}`)}>
                  <td className="nw">{fd(i.fecha)}</td><td><b>{i.titulo}</b>{i.camiones && ` ${i.camiones.patente}`}{i.lugar && <><br /><span className="small muted">{i.lugar}</span></>}</td>
                  <td className="n nw">{!mal.length ? <span className="pill ok">Todo bien</span> : abiertos ? <span className="pill bad">{abiertos} sin resolver</span> : <span className="pill">{mal.length} resueltos</span>}</td></tr>)
            })}</tbody></table></div>)}
        </section>
      </div>
    </>
  )
}

function Listas({ checklists, listo }: { checklists: Checklist[]; listo: () => void }) {
  const [sel, setSel] = useState<Checklist | 'nueva' | null>(null)
  const [f, setF] = useState({ nombre: '', para: 'planta', items: '' })
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (sel && sel !== 'nueva') setF({ nombre: sel.nombre, para: sel.para, items: sel.items.join('\n') }); else setF({ nombre: '', para: 'planta', items: '' }) }, [sel])
  async function guardar(e: FormEvent) {
    e.preventDefault()
    const fila = { nombre: f.nombre.trim(), para: f.para, items: f.items.split('\n').map((x) => x.trim()).filter(Boolean) }
    const { error } = sel && sel !== 'nueva' ? await supabase.from('syh_checklists').update(fila).eq('id', sel.id) : await supabase.from('syh_checklists').insert(fila)
    if (error) setError(textoError(error.message)); else { setSel(null); listo() }
  }
  return (
    <section className="card mt stack">
      <h2>Listas de control</h2>
      <div className="bar">{checklists.map((c) => <button key={c.id} className="small" onClick={() => setSel(c)}>{c.nombre}{!c.activo && ' (de baja)'}</button>)}<button className="small" onClick={() => setSel('nueva')}>+ Lista nueva</button></div>
      {sel && <form className="stack" onSubmit={guardar}>
        <Aviso error={error} />
        <div className="campos">
          <label className="campo">Nombre<input required value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
          <label className="campo">Para<select value={f.para} onChange={(e) => setF({ ...f, para: e.target.value })}><option value="planta">Planta</option><option value="camion">Camión</option><option value="otro">Otro</option></select></label>
        </div>
        <label className="campo">Puntos a controlar (uno por renglón)<textarea rows={10} required value={f.items} onChange={(e) => setF({ ...f, items: e.target.value })} /></label>
        <div className="bar"><button className="pri">Guardar</button>{sel !== 'nueva' && <button type="button" onClick={async () => { await supabase.from('syh_checklists').update({ activo: !sel.activo }).eq('id', sel.id); setSel(null); listo() }}>{sel.activo ? 'Dar de baja' : 'Reactivar'}</button>}
          <button type="button" onClick={() => setSel(null)}>Cancelar</button></div>
      </form>}
    </section>)
}

/** Inspección nueva (con ?lista=) o una ya hecha: puntos ok / mal / no aplica, y los hallazgos */
export function SyhInspeccion() {
  const { id } = useParams()
  const nueva = id === 'nueva'
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const [ins, setIns] = useState<Partial<Insp> | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [camiones, setCamiones] = useState<{ id: number; patente: string }[]>([])
  const [para, setPara] = useState('planta')
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})

  useEffect(() => {
    supabase.from('camiones').select('id, patente').eq('activo', true).order('patente').then(({ data }) => setCamiones(data ?? []))
    if (nueva) {
      const lista = Number(new URLSearchParams(window.location.search).get('lista'))
      supabase.from('syh_checklists').select('*').eq('id', lista).maybeSingle().then(({ data }) => {
        const c = data as Checklist | null
        setIns({ checklist_id: c?.id ?? null, titulo: c?.nombre ?? 'Inspección', fecha: hoyAR() }); setPara(c?.para ?? 'planta')
        setItems((c?.items ?? []).map((it, k) => ({ orden: k, item: it, estado: 'ok', observacion: '', accion: '', plazo: '', resuelto: false })))
      })
    } else {
      supabase.from('syh_inspecciones').select('*, syh_checklists(para)').eq('id', Number(id)).maybeSingle().then(({ data }) => { setIns(data as Insp | null); setPara(data?.syh_checklists?.para ?? 'planta') })
      supabase.from('syh_inspeccion_items').select('*').eq('inspeccion_id', Number(id)).order('orden').then(({ data }) => setItems(((data ?? []) as Item[]).map((x) => ({ ...x, observacion: x.observacion ?? '', accion: x.accion ?? '', plazo: x.plazo ?? '' }))))
    }
  }, [id, nueva])
  if (!ins) return <p className="cargando">Cargando…</p>
  const setI = (k: number, c: Partial<Item>) => setItems((l) => l.map((x, i) => (i === k ? { ...x, ...c } : x)))

  async function guardar(e: FormEvent) {
    e.preventDefault(); setMsg({})
    const fila = { checklist_id: ins!.checklist_id ?? null, titulo: ins!.titulo ?? 'Inspección', fecha: ins!.fecha, lugar: tx(ins!.lugar ?? ''), camion_id: ins!.camion_id ? Number(ins!.camion_id) : null,
      inspector: tx(ins!.inspector ?? ''), observaciones: tx(ins!.observaciones ?? ''), archivo: ins!.archivo ?? null }
    const r = nueva ? await supabase.from('syh_inspecciones').insert(fila).select('id').single() : await supabase.from('syh_inspecciones').update(fila).eq('id', ins!.id!).select('id').single()
    if (r.error) { setMsg({ error: textoError(r.error.message) }); return }
    const iid = r.data.id
    const filas = items.map((x) => ({ inspeccion_id: iid, orden: x.orden, item: x.item, estado: x.estado, observacion: tx(x.observacion), accion: tx(x.accion), plazo: x.plazo || null,
      resuelto: x.resuelto, resuelto_fecha: x.resuelto ? x.resuelto_fecha ?? hoyAR() : null }))
    if (nueva) { const { error } = await supabase.from('syh_inspeccion_items').insert(filas); if (error) { setMsg({ error: textoError(error.message) }); return } }
    else for (const [k, x] of items.entries()) { const { error } = await supabase.from('syh_inspeccion_items').update(filas[k]).eq('id', x.id!); if (error) { setMsg({ error: textoError(error.message) }); return } }
    avisarCambio()
    if (nueva) nav(`/seguridad/inspecciones/${iid}`, { replace: true }); else setMsg({ ok: 'Guardado.' })
  }
  const mal = items.filter((x) => x.estado === 'mal').length

  return (
    <form className="stack" onSubmit={guardar}>
      <p className="small no-imprimir"><Link to="/seguridad/inspecciones">← Inspecciones</Link></p>
      <h1>{ins.titulo}{!nueva && ` · ${fd(ins.fecha)}`}</h1>
      <Aviso {...msg} />
      <fieldset disabled={!puedeEditar} className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <section className="card stack">
          <div className="campos">
            <label className="campo">Fecha<input type="date" required value={ins.fecha ?? ''} onChange={(e) => setIns({ ...ins, fecha: e.target.value })} /></label>
            {para === 'camion' ? <label className="campo">Camión<select required value={ins.camion_id ?? ''} onChange={(e) => setIns({ ...ins, camion_id: Number(e.target.value) || null })}><option value="">Elegí…</option>{camiones.map((c) => <option key={c.id} value={c.id}>{c.patente}</option>)}</select></label>
              : <label className="campo">Lugar<input value={ins.lugar ?? ''} onChange={(e) => setIns({ ...ins, lugar: e.target.value })} placeholder="Planta, depósito, taller…" /></label>}
            <label className="campo">Quién inspeccionó<input value={ins.inspector ?? ''} onChange={(e) => setIns({ ...ins, inspector: e.target.value })} /></label>
          </div>
        </section>
        <section className="card">
          <h2>Puntos a controlar {mal > 0 && <span className="pill bad">{mal} mal</span>}</h2>
          <div className="checklist-items">{items.map((x, k) => (
            <div className="ci" key={k}>
              <span>{x.item}</span>
              <span className="opc" role="group" aria-label={x.item}>
                {(['ok', 'mal', 'na'] as const).map((e) => <button type="button" key={e} className={x.estado === e ? `sel-${e}` : ''} aria-pressed={x.estado === e} onClick={() => setI(k, { estado: e })}>{e === 'ok' ? 'Bien' : e === 'mal' ? 'Mal' : 'No aplica'}</button>)}
              </span>
              {x.estado === 'mal' && <div className="det">
                <input placeholder="Qué se vio" value={x.observacion} onChange={(e) => setI(k, { observacion: e.target.value })} aria-label="Observación" />
                <input placeholder="Qué hay que hacer" value={x.accion} onChange={(e) => setI(k, { accion: e.target.value })} aria-label="Acción" />
                <input type="date" value={x.plazo} onChange={(e) => setI(k, { plazo: e.target.value })} aria-label="Plazo" />
                {!nueva && <label className="small"><input type="checkbox" checked={x.resuelto} onChange={(e) => setI(k, { resuelto: e.target.checked })} /> Resuelto{x.resuelto_fecha ? ` el ${fd(x.resuelto_fecha)}` : ''}</label>}
              </div>}
            </div>))}</div>
        </section>
        <section className="card stack">
          <label className="campo">Observaciones generales<textarea rows={2} value={ins.observaciones ?? ''} onChange={(e) => setIns({ ...ins, observaciones: e.target.value })} /></label>
          <Escaneo valor={ins.archivo ?? null} carpeta="inspecciones" cambiar={(r) => setIns({ ...ins, archivo: r })} etiqueta="Fotos o la planilla firmada" />
        </section>
      </fieldset>
      <div className="bar no-imprimir">{puedeEditar && <button className="pri">Guardar</button>}<button type="button" onClick={() => window.print()}>Imprimir</button></div>
    </form>
  )
}
