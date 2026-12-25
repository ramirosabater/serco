import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { Aviso, avisarCambio, Escaneo, estadoFecha, fd, hoyAR, PillVto, textoError, tx, usePersonas } from './comun'

interface Elemento { id: number; nombre: string; vida_util_meses: number | null; certificacion: boolean; activo: boolean }
interface Entrega { id: number; persona_id: number; fecha: string; firmada: boolean; archivo: string | null; notas: string | null; syh_personas: { nombre: string } | null
  syh_epp_entrega_items: { cantidad: number; talle: string | null; syh_epp_elementos: { nombre: string } | null }[] }
interface Recambio { persona_id: number; persona: string; elemento: string; recambio: string; entregado: string }

// EPP: entregas por persona (con la constancia firmada), recambios que vencen y el catálogo de elementos.
export default function SyhEpp() {
  const nav = useNavigate()
  const [sp] = useSearchParams()
  const { puedeEditar } = useAuth()
  const [entregas, setEntregas] = useState<Entrega[] | null>(null)
  const [recambios, setRecambios] = useState<Recambio[]>([])
  const [elementos, setElementos] = useState<Elemento[]>([])
  const [nueva, setNueva] = useState(!!sp.get('persona'))
  const [catalogo, setCatalogo] = useState(false)
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})
  const [ver, setVer] = useState(0)

  useEffect(() => {
    supabase.from('syh_epp_entregas').select('id, persona_id, fecha, firmada, archivo, notas, syh_personas(nombre), syh_epp_entrega_items(cantidad, talle, syh_epp_elementos(nombre))')
      .order('fecha', { ascending: false }).order('id', { ascending: false }).limit(100).then(({ data }) => setEntregas((data ?? []) as unknown as Entrega[]))
    const en = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)
    supabase.from('syh_epp_vigente').select('persona_id, persona, elemento, recambio, entregado').eq('persona_activa', true).lte('recambio', en).order('recambio')
      .then(({ data }) => setRecambios((data ?? []) as Recambio[]))
    supabase.from('syh_epp_elementos').select('*').order('nombre').then(({ data }) => setElementos((data ?? []) as Elemento[]))
  }, [ver])

  async function marcarFirmada(e: Entrega, archivo?: string | null) {
    const { error } = await supabase.from('syh_epp_entregas').update({ firmada: true, ...(archivo !== undefined ? { archivo } : {}) }).eq('id', e.id)
    if (error) setMsg({ error: textoError(error.message) }); else setVer((v) => v + 1)
  }

  return (
    <>
      <h1>Elementos de protección personal</h1>
      <p className="sub">Cada entrega queda en la constancia de la Res. SRT 299/11 de la persona, para imprimir y firmar.</p>
      <Aviso {...msg} />
      <div className="bar">
        {puedeEditar && <button className="pri" onClick={() => setNueva(!nueva)}>Registrar una entrega</button>}
        <button onClick={() => setCatalogo(!catalogo)}>{catalogo ? 'Cerrar el catálogo' : 'Elementos y vida útil'}</button>
      </div>
      {nueva && <NuevaEntrega elementos={elementos.filter((e) => e.activo)} persona={Number(sp.get('persona')) || null}
        listo={(pid, t) => { setNueva(false); setVer((v) => v + 1); avisarCambio(); if (t) setMsg({ ok: t }); if (pid && sp.get('persona')) nav(`/seguridad/personal/${pid}`) }} />}
      {catalogo && <Catalogo elementos={elementos} puede={puedeEditar} listo={() => setVer((v) => v + 1)} />}

      <div className="grid c2 mt">
        <section className="card">
          <h2>Recambios vencidos y de los próximos 30 días</h2>
          {!recambios.length ? <p className="muted">No hay recambios pendientes.</p> : (
            <div className="tw"><table className="compacta"><tbody>{recambios.map((r, k) => (
              <tr key={k} className="fila" onClick={() => nav(`/seguridad/personal/${r.persona_id}`)}>
                <td><b>{r.persona}</b><br /><span className="small muted">{r.elemento} · entregado el {fd(r.entregado)}</span></td>
                <td className="nw">{fd(r.recambio)}<br /><PillVto v={estadoFecha(r.recambio)} /></td></tr>))}</tbody></table></div>)}
        </section>
        <section className="card">
          <h2>Últimas entregas</h2>
          {entregas === null ? <p className="cargando">Cargando…</p> : !entregas.length ? <p className="muted">Todavía no se registraron entregas.</p> : (
            <div className="tw"><table className="compacta"><tbody>{entregas.map((e) => (
              <tr key={e.id}>
                <td className="nw">{fd(e.fecha)}</td>
                <td><Link to={`/seguridad/personal/${e.persona_id}`}><b>{e.syh_personas?.nombre}</b></Link>
                  <br /><span className="small muted">{e.syh_epp_entrega_items.map((i) => `${i.syh_epp_elementos?.nombre}${i.cantidad > 1 ? ` ×${i.cantidad}` : ''}`).join(', ')}</span></td>
                <td className="n nw">{e.firmada ? <span className="pill ok">Firmada</span> : <><Link to={`/seguridad/personal/${e.persona_id}/constancia`} className="small">Imprimir</Link>
                  {puedeEditar && <><br /><button className="link small" onClick={() => marcarFirmada(e)}>Ya la firmó</button></>}</>}</td>
              </tr>))}</tbody></table></div>)}
        </section>
      </div>
    </>
  )
}

function NuevaEntrega({ elementos, persona, listo }: { elementos: Elemento[]; persona: number | null; listo: (persona?: number, t?: string) => void }) {
  const personas = usePersonas()
  const [pid, setPid] = useState(persona ? String(persona) : '')
  const [fecha, setFecha] = useState(hoyAR())
  const [items, setItems] = useState<Record<number, { cantidad: string; talle: string; marca: string; modelo: string; certificado: boolean }>>({})
  const [archivo, setArchivo] = useState<string | null>(null)
  const [firmada, setFirmada] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const p = personas.find((x) => String(x.id) === pid)
  const marcar = (e: Elemento, on: boolean) => setItems((l) => { const n = { ...l }; if (on) n[e.id] = { cantidad: '1', talle: /ropa|camisa|campera|mameluco/i.test(e.nombre) ? p?.talle_ropa ?? '' : /botin|bota/i.test(e.nombre) ? p?.talle_calzado ?? '' : '', marca: '', modelo: '', certificado: e.certificacion }; else delete n[e.id]; return n })
  const setI = (id: number, c: Partial<(typeof items)[0]>) => setItems((l) => ({ ...l, [id]: { ...l[id], ...c } }))

  async function guardar(ev: FormEvent) {
    ev.preventDefault(); setError(null)
    if (!pid) { setError('Elegí a quién se le entrega.'); return }
    const ids = Object.keys(items).map(Number)
    if (!ids.length) { setError('Marcá al menos un elemento.'); return }
    const { data, error } = await supabase.from('syh_epp_entregas').insert({ persona_id: Number(pid), fecha, firmada: firmada || !!archivo, archivo }).select('id').single()
    if (error) { setError(textoError(error.message)); return }
    const { error: e2 } = await supabase.from('syh_epp_entrega_items').insert(ids.map((id) => ({ entrega_id: data.id, elemento_id: id, cantidad: Number(items[id].cantidad) || 1,
      talle: tx(items[id].talle), marca: tx(items[id].marca), modelo: tx(items[id].modelo), certificado: items[id].certificado })))
    if (e2) { setError(textoError(e2.message)); return }
    listo(Number(pid), `Entrega registrada a ${p?.nombre}. Imprimí la constancia para que la firme.`)
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>Entrega de EPP</h2>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">A quién<select value={pid} onChange={(e) => setPid(e.target.value)} required><option value="">Elegí la persona…</option>
          {personas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
        <label className="campo">Fecha<input type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
      </div>
      <div className="tw"><table className="compacta">
        <thead><tr><th></th><th>Elemento</th><th>Cantidad</th><th>Talle</th><th>Marca</th><th>Modelo</th><th>Certificado</th></tr></thead>
        <tbody>{elementos.map((e) => { const it = items[e.id]; return (
          <tr key={e.id}>
            <td><input type="checkbox" checked={!!it} onChange={(x) => marcar(e, x.target.checked)} aria-label={e.nombre} /></td>
            <td>{e.nombre}{e.vida_util_meses && <span className="small muted"> · cada {e.vida_util_meses} {e.vida_util_meses === 1 ? 'mes' : 'meses'}</span>}</td>
            {it ? <>
              <td><input style={{ width: 60 }} inputMode="numeric" value={it.cantidad} onChange={(x) => setI(e.id, { cantidad: x.target.value })} aria-label="Cantidad" /></td>
              <td><input style={{ width: 70 }} value={it.talle} onChange={(x) => setI(e.id, { talle: x.target.value })} aria-label="Talle" /></td>
              <td><input style={{ width: 110 }} value={it.marca} onChange={(x) => setI(e.id, { marca: x.target.value })} aria-label="Marca" /></td>
              <td><input style={{ width: 110 }} value={it.modelo} onChange={(x) => setI(e.id, { modelo: x.target.value })} aria-label="Modelo" /></td>
              <td><input type="checkbox" checked={it.certificado} onChange={(x) => setI(e.id, { certificado: x.target.checked })} aria-label="Posee certificación" /></td>
            </> : <td colSpan={5}></td>}
          </tr>) })}</tbody>
      </table></div>
      <div className="campos">
        <Escaneo valor={archivo} carpeta="epp" cambiar={setArchivo} etiqueta="Constancia firmada (si ya la tenés escaneada)" />
        <label className="campo"><span>&nbsp;</span><span><input type="checkbox" checked={firmada} onChange={(e) => setFirmada(e.target.checked)} /> Ya firmó la constancia en papel</span></label>
      </div>
      <div className="bar"><button className="pri">Registrar la entrega</button><button type="button" onClick={() => listo()}>Cancelar</button></div>
    </form>
  )
}

function Catalogo({ elementos, puede, listo }: { elementos: Elemento[]; puede: boolean; listo: () => void }) {
  const [nuevo, setNuevo] = useState({ nombre: '', vida: '', cert: true })
  const [error, setError] = useState<string | null>(null)
  async function cambiar(e: Elemento, c: Partial<Elemento>) {
    const { error } = await supabase.from('syh_epp_elementos').update(c).eq('id', e.id)
    if (error) setError(textoError(error.message)); else listo()
  }
  async function agregar(ev: FormEvent) {
    ev.preventDefault()
    const { error } = await supabase.from('syh_epp_elementos').insert({ nombre: nuevo.nombre.trim(), vida_util_meses: Number(nuevo.vida) || null, certificacion: nuevo.cert })
    if (error) setError(textoError(error.message)); else { setNuevo({ nombre: '', vida: '', cert: true }); listo() }
  }
  return (
    <section className="card mt">
      <h2>Elementos y vida útil</h2>
      <p className="small muted">La vida útil define cuándo hay que cambiarlo. Vacía: se cambia cuando se rompe o se gasta.</p>
      <Aviso error={error} />
      <div className="tw"><table className="compacta"><thead><tr><th>Elemento</th><th>Se cambia cada (meses)</th><th>Necesita certificación</th><th></th></tr></thead>
        <tbody>{elementos.map((e) => (
          <tr key={e.id}><td>{e.nombre}{!e.activo && <span className="pill"> de baja</span>}</td>
            <td><input style={{ width: 80 }} inputMode="numeric" defaultValue={e.vida_util_meses ?? ''} disabled={!puede} aria-label={`Vida útil de ${e.nombre}`}
              onBlur={(x) => { const v = Number(x.target.value) || null; if (v !== e.vida_util_meses) cambiar(e, { vida_util_meses: v }) }} /></td>
            <td><input type="checkbox" checked={e.certificacion} disabled={!puede} onChange={(x) => cambiar(e, { certificacion: x.target.checked })} aria-label="Necesita certificación" /></td>
            <td className="n">{puede && <button className="link small" onClick={() => cambiar(e, { activo: !e.activo })}>{e.activo ? 'Dar de baja' : 'Reactivar'}</button>}</td></tr>))}
        </tbody></table></div>
      {puede && <form className="campos fila-form mt" onSubmit={agregar}>
        <label className="campo">Elemento nuevo<input required value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} /></label>
        <label className="campo">Cada (meses)<input inputMode="numeric" value={nuevo.vida} onChange={(e) => setNuevo({ ...nuevo, vida: e.target.value })} /></label>
        <label className="campo"><span>&nbsp;</span><span><input type="checkbox" checked={nuevo.cert} onChange={(e) => setNuevo({ ...nuevo, cert: e.target.checked })} /> Certificación</span></label>
        <button className="small">Agregar</button>
      </form>}
    </section>
  )
}
