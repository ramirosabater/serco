import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { falta, fd, hoyAR, nombreVehiculo, pesos, PillEstado, PillOrden, type OrdenVista, type PlanEstado, type Repuesto } from './comun'

interface Gasto { vehiculo_id: number; total: number; repuestos: number; mano_obra: number; externo: number; combustible: number }

// Tablero de mantenimiento: qué service toca, qué órdenes están abiertas, qué repuestos faltan y cuánto se gastó en el mes.
export default function MantTablero() {
  const nav = useNavigate()
  const [planes, setPlanes] = useState<PlanEstado[] | null>(null)
  const [ordenes, setOrdenes] = useState<OrdenVista[]>([])
  const [bajos, setBajos] = useState<Repuesto[]>([])
  const [gastos, setGastos] = useState<Gasto[]>([])
  const [dominios, setDominios] = useState<Record<number, string>>({})
  const [vehiculos, setVehiculos] = useState<number | null>(null)
  const mes = hoyAR().slice(0, 7) + '-01'

  useEffect(() => {
    supabase.from('mant_planes_estado').select('*').eq('vehiculo_activo', true).in('estado', ['vencido', 'proximo', 'sin_datos'])
      .then(({ data }) => setPlanes(((data ?? []) as PlanEstado[]).sort((a, b) => orden(a) - orden(b))))
    supabase.from('mant_ordenes_vista').select('*').neq('estado', 'cerrada').order('fecha').then(({ data }) => setOrdenes((data ?? []) as OrdenVista[]))
    supabase.from('mant_repuestos').select('*').eq('activo', true).gt('stock_minimo', 0).order('descripcion')
      .then(({ data }) => setBajos(((data ?? []) as Repuesto[]).filter((r) => Number(r.stock) < Number(r.stock_minimo))))
    supabase.from('mant_gastos_mes').select('*').eq('mes', mes).order('total', { ascending: false }).then(({ data }) => setGastos((data ?? []) as Gasto[]))
    supabase.from('mant_vehiculos').select('id, dominio, marca, modelo', { count: 'exact' }).eq('activo', true).then(({ data, count }) => {
      setVehiculos(count ?? 0)
      setDominios(Object.fromEntries((data ?? []).map((v) => [v.id, nombreVehiculo(v)])))
    })
  }, [mes])

  const vencidos = (planes ?? []).filter((p) => p.estado === 'vencido')
  const proximos = (planes ?? []).filter((p) => p.estado === 'proximo')
  const sinDatos = (planes ?? []).filter((p) => p.estado === 'sin_datos')
  const gastoMes = gastos.reduce((s, g) => s + Number(g.total), 0)

  if (vehiculos === 0) return (
    <>
      <h1>Mantenimiento vehicular</h1>
      <div className="card stack mt" style={{ maxWidth: 720 }}>
        <h2>Para empezar</h2>
        <ol className="pasos-inicio">
          <li><b>Cargá los vehículos.</b> Los camiones de la flota se traen con un botón; las camionetas y autos se cargan a mano.</li>
          <li><b>Armá el plan de service de cada uno:</b> qué se hace cada cuántos km o cada cuántos días, y cuándo se hizo por última vez.</li>
          <li><b>Cargá los km y el combustible</b> a medida que pasan: con eso el sistema avisa cuándo toca cada service.</li>
          <li><b>Abrí una orden de trabajo</b> por cada service o falla: repuestos usados, taller y costos.</li>
        </ol>
        <div><Link to="/mantenimiento/vehiculos"><button className="pri">Cargar los vehículos</button></Link></div>
      </div>
    </>
  )

  return (
    <>
      <h1>Mantenimiento vehicular</h1>
      <p className="sub">Qué toca hacer, qué está en el taller y cuánto se gastó este mes.</p>
      <div className="grid k4">
        <Link to="/mantenimiento/vehiculos" className={`card kpi ${vencidos.length ? 'alerta' : ''}`}><div className="v">{vencidos.length}</div><div className="l">service vencidos</div></Link>
        <div className="card kpi"><div className="v">{proximos.length}</div><div className="l">service próximos</div></div>
        <Link to="/mantenimiento/ordenes" className="card kpi"><div className="v">{ordenes.length}</div><div className="l">órdenes de trabajo abiertas</div></Link>
        <div className="card kpi"><div className="v">{pesos(gastoMes)}</div><div className="l">gastado este mes</div></div>
      </div>

      <div className="grid c2 mt">
        <section className="card">
          <h2>Service que toca</h2>
          {planes === null ? <p className="cargando">Cargando…</p> : !vencidos.length && !proximos.length
            ? <p className="muted">No hay service vencido ni próximo.</p>
            : <div className="tw"><table className="compacta"><tbody>
              {[...vencidos, ...proximos].map((p) => (
                <tr key={p.id}>
                  <td><Link to={`/mantenimiento/vehiculos/${p.vehiculo_id}`}><b>{p.dominio}</b></Link><br /><span className="small muted">{p.tarea}</span></td>
                  <td><PillEstado e={p.estado} /><br /><span className="small muted">{falta(p)}</span></td>
                  <td className="n"><button className="small" onClick={() => nav(`/mantenimiento/ordenes/nueva?vehiculo=${p.vehiculo_id}&plan=${p.id}`)}>Abrir orden</button></td>
                </tr>))}
            </tbody></table></div>}
          {sinDatos.length > 0 && <p className="small muted mt">{sinDatos.length} tareas del plan sin la fecha o el km de la última vez: cargalos en la ficha de cada vehículo para que avise.</p>}
        </section>

        <section className="card">
          <h2>Órdenes de trabajo abiertas</h2>
          {!ordenes.length ? <p className="muted">No hay órdenes abiertas.</p>
            : <div className="tw"><table className="compacta"><tbody>
              {ordenes.map((o) => (
                <tr key={o.id} className="fila" onClick={() => nav(`/mantenimiento/ordenes/${o.id}`)}>
                  <td className="nw">Nº {o.id}<br /><span className="small muted">{fd(o.fecha)}</span></td>
                  <td><b>{o.dominio}</b><br /><span className="small muted">{o.falla ?? o.tareas ?? (o.tipo === 'preventivo' ? 'Service' : 'Reparación')}</span></td>
                  <td className="n"><PillOrden e={o.estado} /><br /><span className="small muted">{o.taller ?? 'Taller propio'}</span></td>
                </tr>))}
            </tbody></table></div>}
          <p className="mt"><Link to="/mantenimiento/ordenes/nueva"><button>Nueva orden de trabajo</button></Link></p>
        </section>

        <section className="card">
          <h2>Repuestos por debajo del mínimo</h2>
          {!bajos.length ? <p className="muted">Ningún repuesto está por debajo del mínimo.</p>
            : <table className="compacta"><tbody>{bajos.map((r) => (
              <tr key={r.id}><td>{r.descripcion}{r.codigo && <span className="small muted"> · {r.codigo}</span>}</td>
                <td className="n"><span className="pill bad">{Number(r.stock)} de {Number(r.stock_minimo)} {r.unidad}</span></td></tr>))}
            </tbody></table>}
        </section>

        <section className="card">
          <h2>Gasto del mes por vehículo</h2>
          {!gastos.length ? <p className="muted">Todavía no hay gastos este mes.</p>
            : <table className="compacta"><thead><tr><th>Vehículo</th><th className="n">Taller y repuestos</th><th className="n">Combustible</th><th className="n">Total</th></tr></thead>
              <tbody>{gastos.slice(0, 8).map((g) => (
                <tr key={g.vehiculo_id}><td><Link to={`/mantenimiento/vehiculos/${g.vehiculo_id}`}>{dominios[g.vehiculo_id] ?? `#${g.vehiculo_id}`}</Link></td>
                  <td className="n">{pesos(Number(g.repuestos) + Number(g.mano_obra) + Number(g.externo))}</td>
                  <td className="n">{pesos(g.combustible)}</td><td className="n"><b>{pesos(g.total)}</b></td></tr>))}
              </tbody></table>}
        </section>
      </div>
    </>
  )
}

const orden = (p: PlanEstado) => (p.estado === 'vencido' ? 0 : p.estado === 'proximo' ? 1 : 2) * 1e6 + Math.min(p.km_restantes ?? 1e5, (p.dias_restantes ?? 1e3) * 100)
