import { Fragment, useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { AREAS, avisarCambio, Aviso, cant, EST_SOLICITUD, fd, nu, Pill, textoError, useAprueba } from './comun'

interface Item { id?: number; descripcion: string; cantidad: string | number; unidad: string; repuesto_id: number | null }
interface Sol { id: number; fecha: string; area: string; motivo: string; urgencia: string; estado: string; motivo_rechazo: string | null; aprobado_fecha: string | null
  vehiculo_id: number | null; solicitante: { nombre: string } | null; aprobador: { nombre: string } | null; mant_vehiculos: { dominio: string } | null
  adm_solicitud_items: { id: number; descripcion: string; cantidad: number; unidad: string; repuesto_id: number | null }[]; adm_ordenes_compra: { id: number }[] }

// Solicitudes de compra: alguien pide, el dueño o la gerencia aprueba, y administración arma la orden de compra.
export default function AdmSolicitudes() {
  const [qs, setQs] = useSearchParams()
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const aprueba = useAprueba()
  const [ver, setVer] = useState('activas')
  const [lista, setLista] = useState<Sol[] | null>(null)
  const [abierta, setAbierta] = useState<number | null>(Number(qs.get('ver')) || null)
  const [nueva, setNueva] = useState(qs.get('nueva') === '1')
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})
  const [rechazo, setRechazo] = useState('')

  const cargar = () => {
    let q = supabase.from('adm_solicitudes').select('*, solicitante:perfiles!adm_solicitudes_solicitante_fkey(nombre), aprobador:perfiles!adm_solicitudes_aprobado_por_fkey(nombre), mant_vehiculos(dominio), adm_solicitud_items(*), adm_ordenes_compra(id)')
      .order('fecha', { ascending: false }).order('id', { ascending: false }).limit(200)
    if (ver === 'activas') q = q.in('estado', ['pendiente', 'aprobada'])
    else if (ver !== 'todas') q = q.eq('estado', ver)
    q.then(({ data, error }) => { if (error) setMsg({ error: textoError(error.message) }); setLista((data ?? []) as unknown as Sol[]) })
  }
  useEffect(cargar, [ver]) // eslint-disable-line react-hooks/exhaustive-deps

  async function cambiarEstado(s: Sol, estado: string) {
    setMsg({})
    if (estado === 'rechazada' && !rechazo.trim()) { setMsg({ error: 'Escribí por qué se rechaza.' }); return }
    const { error } = await supabase.from('adm_solicitudes').update({ estado, ...(estado === 'rechazada' ? { motivo_rechazo: rechazo.trim() } : {}) }).eq('id', s.id)
    if (error) { setMsg({ error: textoError(error.message) }); return }
    setMsg({ ok: `Solicitud Nº ${s.id}: ${EST_SOLICITUD[estado][1].toLowerCase()}.` }); setRechazo(''); cargar(); avisarCambio()
  }

  return (
    <>
      <h1>Solicitudes de compra</h1>
      <p className="sub">Cualquiera del equipo pide; el dueño o la gerencia aprueba; administración compra.</p>
      <div className="bar">
        {puedeEditar && <button className="pri" onClick={() => setNueva(!nueva)}>Nueva solicitud</button>}
        <select value={ver} onChange={(e) => setVer(e.target.value)} aria-label="Qué solicitudes ver">
          <option value="activas">Pendientes y aprobadas</option><option value="pendiente">Pendientes de aprobación</option><option value="aprobada">Aprobadas (para comprar)</option>
          <option value="comprada">Con orden de compra</option><option value="rechazada">Rechazadas</option><option value="todas">Todas</option>
        </select>
      </div>
      <Aviso {...msg} />
      {nueva && <NuevaSolicitud listo={(id) => { setNueva(false); setQs({}); setMsg({ ok: `Solicitud Nº ${id} cargada${aprueba ? '' : ': queda esperando la aprobación'}.` }); setAbierta(id); cargar(); avisarCambio() }} cancelar={() => { setNueva(false); setQs({}) }} />}

      <div className="card mt tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !lista.length ? <p className="muted">No hay solicitudes con este filtro.</p> : (
          <table>
            <thead><tr><th>Nº</th><th>Fecha</th><th>Pedido</th><th>Área</th><th>Pidió</th><th>Estado</th></tr></thead>
            <tbody>{lista.map((s) => <Fragment key={s.id}>
              <tr className="fila" onClick={() => setAbierta(abierta === s.id ? null : s.id)}>
                <td>{s.id}</td><td className="nw">{fd(s.fecha)}</td>
                <td>{s.motivo}{s.urgencia === 'urgente' && <> <span className="pill bad">Urgente</span></>}<br />
                  <span className="small muted">{s.adm_solicitud_items.map((i) => `${cant(i.cantidad)} ${i.unidad} ${i.descripcion}`).join(' · ')}</span></td>
                <td>{AREAS[s.area]}{s.mant_vehiculos && <span className="small muted"> · {s.mant_vehiculos.dominio}</span>}</td>
                <td>{s.solicitante?.nombre ?? '—'}</td><td><Pill e={s.estado} mapa={EST_SOLICITUD} /></td>
              </tr>
              {abierta === s.id && <tr><td colSpan={6} style={{ background: 'var(--bg)' }}>
                <div className="stack" style={{ gap: 8, padding: '6px 4px' }}>
                  <table className="compacta"><thead><tr><th>Qué</th><th className="n">Cantidad</th></tr></thead>
                    <tbody>{s.adm_solicitud_items.map((i) => <tr key={i.id}><td>{i.descripcion}{i.repuesto_id && <span className="small muted"> · repuesto del stock</span>}</td><td className="n">{cant(i.cantidad)} {i.unidad}</td></tr>)}</tbody></table>
                  {s.aprobado_fecha && <span className="small muted">{s.estado === 'rechazada' ? 'Rechazó' : 'Aprobó'} {s.aprobador?.nombre ?? ''} el {fd(s.aprobado_fecha.slice(0, 10))}{s.motivo_rechazo ? `: ${s.motivo_rechazo}` : ''}</span>}
                  <div className="bar" style={{ margin: 0 }}>
                    {s.estado === 'pendiente' && aprueba && <>
                      <button className="pri" onClick={() => cambiarEstado(s, 'aprobada')}>Aprobar</button>
                      <input placeholder="Motivo del rechazo" value={rechazo} onChange={(e) => setRechazo(e.target.value)} />
                      <button className="peligro" onClick={() => cambiarEstado(s, 'rechazada')}>Rechazar</button></>}
                    {s.estado === 'pendiente' && !aprueba && <span className="small muted">Espera la aprobación del dueño o la gerencia.</span>}
                    {s.estado === 'aprobada' && puedeEditar && <button className="pri" onClick={() => nav(`/administracion/ordenes/nueva?solicitud=${s.id}`)}>Armar la orden de compra</button>}
                    {s.adm_ordenes_compra.map((o) => <button key={o.id} onClick={() => nav(`/administracion/ordenes/${o.id}`)}>Ver orden de compra Nº {o.id}</button>)}
                    {['pendiente', 'aprobada'].includes(s.estado) && puedeEditar && <button onClick={() => cambiarEstado(s, 'anulada')}>Anular</button>}
                  </div>
                </div>
              </td></tr>}
            </Fragment>)}</tbody>
          </table>)}
      </div>
    </>
  )
}

function NuevaSolicitud({ listo, cancelar }: { listo: (id: number) => void; cancelar: () => void }) {
  const [f, setF] = useState({ area: 'taller', motivo: '', urgencia: 'normal', vehiculo_id: '' })
  const [items, setItems] = useState<Item[]>([{ descripcion: '', cantidad: '1', unidad: 'u', repuesto_id: null }])
  const [repuestos, setRepuestos] = useState<{ id: number; descripcion: string; unidad: string; stock: number }[]>([])
  const [vehiculos, setVehiculos] = useState<{ id: number; dominio: string }[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    supabase.from('mant_repuestos').select('id, descripcion, unidad, stock').eq('activo', true).order('descripcion').then(({ data }) => setRepuestos(data ?? []))
    supabase.from('mant_vehiculos').select('id, dominio').eq('activo', true).order('dominio').then(({ data }) => setVehiculos(data ?? []))
  }, [])
  const setI = (i: number, k: keyof Item, v: string | number | null) => setItems(items.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
  async function guardar(e: FormEvent) {
    e.preventDefault(); setError(null)
    const filas = items.filter((i) => i.descripcion.trim())
    if (!filas.length) { setError('Cargá al menos un renglón con lo que hay que comprar.'); return }
    const { data, error } = await supabase.from('adm_solicitudes').insert({ area: f.area, motivo: f.motivo.trim(), urgencia: f.urgencia, vehiculo_id: f.vehiculo_id ? Number(f.vehiculo_id) : null }).select('id').single()
    if (error) { setError(textoError(error.message)); return }
    const { error: e2 } = await supabase.from('adm_solicitud_items').insert(filas.map((i) => ({ solicitud_id: data.id, descripcion: i.descripcion.trim(), cantidad: nu(String(i.cantidad)) ?? 1, unidad: i.unidad || 'u', repuesto_id: i.repuesto_id })))
    if (e2) { setError(textoError(e2.message)); return }
    listo(data.id)
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>Nueva solicitud de compra</h2>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Para qué<input required value={f.motivo} onChange={(e) => setF({ ...f, motivo: e.target.value })} placeholder="Service de la camioneta AA001BB" /></label>
        <label className="campo">Área<select value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })}>{Object.entries(AREAS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="campo">Urgencia<select value={f.urgencia} onChange={(e) => setF({ ...f, urgencia: e.target.value })}><option value="normal">Normal</option><option value="urgente">Urgente</option></select></label>
        <label className="campo">Vehículo (si es para uno)<select value={f.vehiculo_id} onChange={(e) => setF({ ...f, vehiculo_id: e.target.value })}><option value="">—</option>{vehiculos.map((v) => <option key={v.id} value={v.id}>{v.dominio}</option>)}</select></label>
      </div>
      <table className="items-edit"><thead><tr><th>Qué hay que comprar</th><th style={{ width: 110 }}>Cantidad</th><th style={{ width: 90 }}>Unidad</th><th style={{ width: 260 }}>Repuesto del stock (opcional)</th><th></th></tr></thead>
        <tbody>{items.map((i, j) => (
          <tr key={j}>
            <td><input value={i.descripcion} onChange={(e) => setI(j, 'descripcion', e.target.value)} aria-label="Qué" /></td>
            <td><input inputMode="decimal" value={i.cantidad} onChange={(e) => setI(j, 'cantidad', e.target.value)} aria-label="Cantidad" /></td>
            <td><input value={i.unidad} onChange={(e) => setI(j, 'unidad', e.target.value)} aria-label="Unidad" /></td>
            <td><select value={i.repuesto_id ?? ''} aria-label="Repuesto del stock" onChange={(e) => {
              const r = repuestos.find((x) => x.id === Number(e.target.value))
              setItems(items.map((x, k) => (k === j ? { ...x, repuesto_id: r?.id ?? null, descripcion: x.descripcion || r?.descripcion || '', unidad: r?.unidad ?? x.unidad } : x)))
            }}><option value="">—</option>{repuestos.map((r) => <option key={r.id} value={r.id}>{r.descripcion} (stock {cant(r.stock)})</option>)}</select></td>
            <td>{items.length > 1 && <button type="button" className="link small" onClick={() => setItems(items.filter((_, k) => k !== j))}>Quitar</button>}</td>
          </tr>))}</tbody></table>
      <div className="bar"><button type="button" onClick={() => setItems([...items, { descripcion: '', cantidad: '1', unidad: 'u', repuesto_id: null }])}>Agregar renglón</button></div>
      <span className="small muted">Si es un repuesto del stock, al recibirlo entra solo al stock de mantenimiento.</span>
      <div className="bar"><button className="pri">Mandar la solicitud</button><button type="button" onClick={cancelar}>Cancelar</button></div>
    </form>
  )
}
