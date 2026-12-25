import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { fd, pesos, PillOrden, useVehiculos, type OrdenVista } from './comun'

// Órdenes de trabajo: services y reparaciones, con su taller y su costo.
export default function MantOrdenes() {
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const vehiculos = useVehiculos(false)
  const [ver, setVer] = useState<'abiertas' | 'cerradas' | 'todas'>('abiertas')
  const [vehiculo, setVehiculo] = useState('')
  const [tipo, setTipo] = useState('')
  const [lista, setLista] = useState<OrdenVista[] | null>(null)

  useEffect(() => {
    setLista(null)
    let q = supabase.from('mant_ordenes_vista').select('*').order('fecha', { ascending: false }).order('id', { ascending: false }).limit(300)
    if (ver === 'abiertas') q = q.neq('estado', 'cerrada')
    if (ver === 'cerradas') q = q.eq('estado', 'cerrada')
    if (vehiculo) q = q.eq('vehiculo_id', Number(vehiculo))
    if (tipo) q = q.eq('tipo', tipo)
    q.then(({ data }) => setLista((data ?? []) as OrdenVista[]))
  }, [ver, vehiculo, tipo])

  const total = (lista ?? []).reduce((s, o) => s + Number(o.costo_total), 0)
  return (
    <>
      <h1>Órdenes de trabajo</h1>
      <p className="sub">Cada service y cada reparación, con lo que se hizo, los repuestos y el costo.</p>
      <div className="bar">
        {puedeEditar && <button className="pri" onClick={() => nav('/mantenimiento/ordenes/nueva')}>Nueva orden</button>}
        <select value={ver} onChange={(e) => setVer(e.target.value as typeof ver)} aria-label="Qué órdenes ver">
          <option value="abiertas">Abiertas y en curso</option><option value="cerradas">Cerradas</option><option value="todas">Todas</option>
        </select>
        <select value={vehiculo} onChange={(e) => setVehiculo(e.target.value)} aria-label="Vehículo">
          <option value="">Todos los vehículos</option>{vehiculos.map((v) => <option key={v.id} value={v.id}>{v.dominio}</option>)}
        </select>
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo">
          <option value="">Service y reparaciones</option><option value="preventivo">Solo service (preventivo)</option><option value="correctivo">Solo reparaciones (fallas)</option>
        </select>
      </div>
      <div className="card tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !lista.length ? <p className="muted">No hay órdenes con este filtro.</p> : (
          <table>
            <thead><tr><th>Nº</th><th>Fecha</th><th>Vehículo</th><th>Qué</th><th>Taller</th><th>Estado</th><th className="n">Costo</th></tr></thead>
            <tbody>{lista.map((o) => (
              <tr key={o.id} className="fila" onClick={() => nav(`/mantenimiento/ordenes/${o.id}`)}>
                <td>{o.id}</td>
                <td className="nw">{fd(o.fecha)}{o.fecha_cierre && <><br /><span className="small muted">cerró {fd(o.fecha_cierre)}</span></>}</td>
                <td><b>{o.dominio}</b></td>
                <td>{o.tipo === 'preventivo' ? 'Service' : 'Reparación'}<br /><span className="small muted">{o.trabajo ?? o.falla ?? o.tareas ?? ''}</span></td>
                <td>{o.taller ?? <span className="muted">Propio</span>}</td>
                <td><PillOrden e={o.estado} /></td>
                <td className="n">{pesos(o.costo_total)}</td>
              </tr>))}
            </tbody>
            <tfoot><tr><td colSpan={6} className="muted">{lista.length} órdenes</td><td className="n"><b>{pesos(total)}</b></td></tr></tfoot>
          </table>)}
      </div>
    </>
  )
}
