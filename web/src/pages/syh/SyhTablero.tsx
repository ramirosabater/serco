import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { fd, GRAVEDAD, hoyAR, Pill, EST_ACC, PillVto, TIPO_VTO, TIPOS_ACC, type Vto } from './comun'

interface Acc { id: number; fecha: string; tipo: string; descripcion: string; gravedad: string | null; estado: string; dias_perdidos: number | null; syh_personas: { nombre: string } | null }

// Tablero de seguridad e higiene: días sin accidentes, lo vencido y lo que vence pronto.
export default function SyhTablero() {
  const nav = useNavigate()
  const [vtos, setVtos] = useState<Vto[] | null>(null)
  const [accs, setAccs] = useState<Acc[]>([])
  const [ultimoAcc, setUltimoAcc] = useState<string | null | undefined>(undefined)
  const [inicio, setInicio] = useState('')
  const [personas, setPersonas] = useState(0)
  const [filtro, setFiltro] = useState<'urgente' | 'sin_cargar' | 'todo'>('urgente')

  useEffect(() => {
    supabase.from('syh_vencimientos').select('*').order('vence', { nullsFirst: false }).then(({ data }) => setVtos((data ?? []) as Vto[]))
    supabase.from('syh_accidentes').select('id, fecha, tipo, descripcion, gravedad, estado, dias_perdidos, syh_personas(nombre)').order('fecha', { ascending: false }).limit(8)
      .then(({ data }) => setAccs((data ?? []) as unknown as Acc[]))
    supabase.from('syh_accidentes').select('fecha').in('tipo', ['accidente', 'in_itinere']).order('fecha', { ascending: false }).limit(1)
      .then(({ data }) => setUltimoAcc(data?.[0]?.fecha ?? null))
    supabase.from('parametros').select('valor').eq('clave', 'syh_inicio_sin_accidentes').maybeSingle().then(({ data }) => setInicio(String(data?.valor ?? '')))
    supabase.from('syh_personas').select('id', { count: 'exact', head: true }).eq('activo', true).then(({ count }) => setPersonas(count ?? 0))
  }, [])

  const desde = ultimoAcc ?? (inicio || null)
  const diasSin = desde ? Math.max(0, Math.round((new Date(hoyAR() + 'T00:00:00Z').getTime() - new Date(desde + 'T00:00:00Z').getTime()) / 864e5)) : null
  const l = vtos ?? []
  const cuenta = (e: Vto['estado']) => l.filter((v) => v.estado === e).length
  const vis = useMemo(() => l.filter((v) => filtro === 'todo' ? true : filtro === 'sin_cargar' ? v.estado === 'sin_cargar' : v.estado === 'vencido' || v.estado === 'por_vencer')
    .sort((a, b) => (a.estado === 'vencido' ? 0 : 1) - (b.estado === 'vencido' ? 0 : 1) || String(a.vence).localeCompare(String(b.vence))), [l, filtro])

  return (
    <>
      <h1>Seguridad e higiene</h1>
      <p className="sub">Lo vencido y lo que vence en los próximos días: exámenes, capacitaciones, EPP, matafuegos, seguros y acciones pendientes.</p>
      <div className="grid k4">
        <div className="card kpi"><div className="dias-sin">{diasSin ?? '—'}</div><div className="l">{desde ? `días sin accidentes (desde el ${fd(desde)})` : 'días sin accidentes: cargá la fecha de inicio en Configuración (syh_inicio_sin_accidentes)'}</div></div>
        <button className={`card kpi ${cuenta('vencido') ? 'alerta' : ''}`} onClick={() => setFiltro('urgente')}><div className="v">{cuenta('vencido')}</div><div className="l">vencidos</div></button>
        <button className="card kpi" onClick={() => setFiltro('urgente')}><div className="v">{cuenta('por_vencer')}</div><div className="l">vencen pronto</div></button>
        <button className="card kpi" onClick={() => setFiltro('sin_cargar')}><div className="v">{cuenta('sin_cargar')}</div><div className="l">sin cargar · {personas} personas activas</div></button>
      </div>
      <section className="card mt">
        <div className="bar" style={{ justifyContent: 'space-between', margin: 0 }}>
          <h2 style={{ margin: 0 }}>{filtro === 'urgente' ? 'Vencido y por vencer' : filtro === 'sin_cargar' ? 'Falta cargar' : 'Todo'}</h2>
          <select value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)} aria-label="Qué ver">
            <option value="urgente">Vencido y por vencer</option><option value="sin_cargar">Falta cargar</option><option value="todo">Todo</option></select>
        </div>
        {vtos === null ? <p className="cargando">Cargando…</p> : !vis.length ? <p className="muted">{filtro === 'urgente' ? 'No hay nada vencido ni por vencer.' : 'Nada para mostrar.'}</p> : (
          <div className="tw"><table className="compacta">
            <thead><tr><th>Qué</th><th>Quién o dónde</th><th>Detalle</th><th>Vence</th><th>Estado</th></tr></thead>
            <tbody>{vis.slice(0, 150).map((v, k) => (
              <tr key={k} className="fila" onClick={() => nav(v.link)}>
                <td className="nw">{TIPO_VTO[v.tipo] ?? v.tipo}</td><td><b>{v.nombre}</b></td><td className="small">{v.detalle}</td>
                <td className="nw">{fd(v.vence)}</td><td className="nw"><PillVto v={v} /></td></tr>))}
            </tbody></table></div>)}
        {vis.length > 150 && <p className="small muted">y {vis.length - 150} más.</p>}
      </section>
      <section className="card mt">
        <div className="bar" style={{ justifyContent: 'space-between', margin: 0 }}>
          <h2 style={{ margin: 0 }}>Últimos accidentes e incidentes</h2>
          <Link to="/seguridad/accidentes/nuevo"><button>Registrar uno</button></Link>
        </div>
        {!accs.length ? <p className="muted">No hay accidentes ni incidentes cargados.</p> : (
          <div className="tw"><table className="compacta"><tbody>{accs.map((a) => (
            <tr key={a.id} className="fila" onClick={() => nav(`/seguridad/accidentes/${a.id}`)}>
              <td className="nw">{fd(a.fecha)}<br /><span className="small muted">{TIPOS_ACC[a.tipo]}</span></td>
              <td>{a.descripcion}{a.syh_personas && <><br /><span className="small muted">{a.syh_personas.nombre}{a.gravedad ? ` · ${GRAVEDAD[a.gravedad]}` : ''}{a.dias_perdidos ? ` · ${a.dias_perdidos} días perdidos` : ''}</span></>}</td>
              <td className="n"><Pill e={a.estado} mapa={EST_ACC} /></td></tr>))}</tbody></table></div>)}
      </section>
    </>
  )
}
