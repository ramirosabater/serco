import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { estadoFecha, fd, Pill, PillVto, RESULTADO, SECTORES, TIPOS_ACC, TIPOS_EXAMEN, EST_ACC, type Persona } from './comun'
import { FormPersona } from './SyhPersonal'
import { FormExamen } from './SyhSalud'

interface EppV { elemento_id: number; elemento: string; entregado: string; cantidad: number; talle: string | null; recambio: string | null }
interface CapE { tema_id: number; tema: string; cada_meses: number | null; ultima: string | null; vence: string | null }
interface Exa { id: number; tipo: string; fecha: string; resultado: string; restricciones: string | null; vence: string | null; prestador: string | null; archivo: string | null }
interface Acc { id: number; fecha: string; tipo: string; descripcion: string; estado: string; dias_perdidos: number | null }
interface Cap { capacitacion_id: number; aprobo: boolean | null; syh_capacitaciones: { fecha: string; horas: number | null; syh_temas: { nombre: string } | null } | null }

// Ficha de una persona: EPP vigente, capacitaciones por tema, exámenes médicos y accidentes.
export default function SyhPersona() {
  const { id } = useParams()
  const pid = Number(id)
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const [p, setP] = useState<Persona | null | undefined>(undefined)
  const [epp, setEpp] = useState<EppV[]>([])
  const [caps, setCaps] = useState<CapE[]>([])
  const [hechas, setHechas] = useState<Cap[]>([])
  const [exa, setExa] = useState<Exa[]>([])
  const [accs, setAccs] = useState<Acc[]>([])
  const [editar, setEditar] = useState(false)
  const [nuevoExa, setNuevoExa] = useState(false)
  const [ver, setVer] = useState(0)

  useEffect(() => {
    supabase.from('syh_personas').select('*').eq('id', pid).maybeSingle().then(({ data }) => setP(data as Persona | null))
    supabase.from('syh_epp_vigente').select('elemento_id, elemento, entregado, cantidad, talle, recambio').eq('persona_id', pid).order('elemento').then(({ data }) => setEpp((data ?? []) as EppV[]))
    supabase.from('syh_capacitacion_estado').select('tema_id, tema, cada_meses, ultima, vence').eq('persona_id', pid).order('tema').then(({ data }) => setCaps((data ?? []) as CapE[]))
    supabase.from('syh_capacitacion_asistentes').select('capacitacion_id, aprobo, syh_capacitaciones(fecha, horas, syh_temas(nombre))').eq('persona_id', pid)
      .then(({ data }) => setHechas(((data ?? []) as unknown as Cap[]).sort((a, b) => String(b.syh_capacitaciones?.fecha).localeCompare(String(a.syh_capacitaciones?.fecha)))))
    supabase.from('syh_examenes').select('id, tipo, fecha, resultado, restricciones, vence, prestador, archivo').eq('persona_id', pid).order('fecha', { ascending: false }).then(({ data }) => setExa((data ?? []) as Exa[]))
    supabase.from('syh_accidentes').select('id, fecha, tipo, descripcion, estado, dias_perdidos').eq('persona_id', pid).order('fecha', { ascending: false }).then(({ data }) => setAccs((data ?? []) as Acc[]))
  }, [pid, ver])

  if (p === undefined) return <p className="cargando">Cargando…</p>
  if (p === null) return <p>No existe esa persona. <Link to="/seguridad/personal">Volver al personal</Link></p>
  return (
    <>
      <p className="small"><Link to="/seguridad/personal">← Personal</Link></p>
      <h1>{p.nombre}{!p.activo && <span className="pill"> de baja</span>}</h1>
      <p className="sub">{SECTORES[p.sector]}{p.puesto ? ` · ${p.puesto}` : ''}{p.dni ? ` · DNI ${p.dni}` : ''}{p.fecha_ingreso ? ` · ingresó el ${fd(p.fecha_ingreso)}` : ''}
        {p.talle_ropa || p.talle_calzado ? ` · talles: ${[p.talle_ropa && `ropa ${p.talle_ropa}`, p.talle_calzado && `calzado ${p.talle_calzado}`].filter(Boolean).join(', ')}` : ''}</p>
      {puedeEditar && <div className="bar">
        <button onClick={() => setEditar(!editar)}>Editar los datos</button>
        <Link to={`/seguridad/epp?persona=${p.id}`}><button className="pri">Entregar EPP</button></Link>
        <Link to={`/seguridad/personal/${p.id}/constancia`}><button>Constancia de entrega de EPP (Res. SRT 299/11)</button></Link>
      </div>}
      {editar && <FormPersona p={p} listo={() => { setEditar(false); setVer((v) => v + 1) }} />}

      <div className="grid c2 mt">
        <section className="card">
          <h2>EPP entregado</h2>
          {!epp.length ? <p className="muted">Todavía no se le entregó EPP.</p> : (
            <div className="tw"><table className="compacta"><thead><tr><th>Elemento</th><th>Entregado</th><th>Recambio</th></tr></thead>
              <tbody>{epp.map((e) => (
                <tr key={e.elemento_id}><td>{e.elemento}{e.talle && <span className="small muted"> · talle {e.talle}</span>}{e.cantidad > 1 && <span className="small muted"> · {e.cantidad}</span>}</td>
                  <td className="nw">{fd(e.entregado)}</td><td className="nw">{e.recambio ? <>{fd(e.recambio)} <PillVto v={estadoFecha(e.recambio)} /></> : '—'}</td></tr>))}
              </tbody></table></div>)}
        </section>
        <section className="card">
          <h2>Capacitaciones que le corresponden</h2>
          {!caps.length ? <p className="muted">Ningún tema está asignado a su sector (se cambia en Capacitaciones → Temas).</p> : (
            <div className="tw"><table className="compacta"><thead><tr><th>Tema</th><th>Última vez</th><th>Vence</th></tr></thead>
              <tbody>{caps.map((c) => (
                <tr key={c.tema_id}><td>{c.tema}{c.cada_meses && <span className="small muted"> · cada {c.cada_meses} meses</span>}</td><td className="nw">{fd(c.ultima)}</td>
                  <td className="nw">{c.ultima ? (c.vence ? <>{fd(c.vence)} <PillVto v={estadoFecha(c.vence)} /></> : <span className="pill ok">Hecha</span>) : <span className="pill bad">Falta</span>}</td></tr>))}
              </tbody></table></div>)}
          {hechas.length > 0 && <p className="small muted mt">Todas las que hizo: {hechas.map((h) => `${h.syh_capacitaciones?.syh_temas?.nombre} (${fd(h.syh_capacitaciones?.fecha)})`).join(' · ')}</p>}
        </section>
        <section className="card">
          <div className="bar" style={{ justifyContent: 'space-between', margin: 0 }}>
            <h2 style={{ margin: 0 }}>Exámenes médicos</h2>
            {puedeEditar && <button className="small" onClick={() => setNuevoExa(!nuevoExa)}>Cargar un examen</button>}
          </div>
          {nuevoExa && <FormExamen persona={p.id} listo={() => { setNuevoExa(false); setVer((v) => v + 1) }} />}
          {!exa.length ? <p className="muted">No tiene exámenes cargados.</p> : (
            <div className="tw"><table className="compacta"><tbody>{exa.map((e, k) => (
              <tr key={e.id}><td className="nw">{fd(e.fecha)}<br /><span className="small muted">{TIPOS_EXAMEN[e.tipo]}</span></td>
                <td><Pill e={e.resultado} mapa={RESULTADO} />{e.restricciones && <><br /><span className="small">{e.restricciones}</span></>}{e.prestador && <><br /><span className="small muted">{e.prestador}</span></>}</td>
                <td className="nw">{e.vence ? <>vence {fd(e.vence)}{k === 0 && <> <PillVto v={estadoFecha(e.vence)} /></>}</> : ''}</td></tr>))}
            </tbody></table></div>)}
        </section>
        <section className="card">
          <h2>Accidentes e incidentes</h2>
          {!accs.length ? <p className="muted">Ninguno.</p> : (
            <div className="tw"><table className="compacta"><tbody>{accs.map((a) => (
              <tr key={a.id} className="fila" onClick={() => nav(`/seguridad/accidentes/${a.id}`)}>
                <td className="nw">{fd(a.fecha)}<br /><span className="small muted">{TIPOS_ACC[a.tipo]}</span></td><td>{a.descripcion}{a.dias_perdidos ? <span className="small muted"> · {a.dias_perdidos} días perdidos</span> : null}</td>
                <td className="n"><Pill e={a.estado} mapa={EST_ACC} /></td></tr>))}</tbody></table></div>)}
        </section>
      </div>
    </>
  )
}
