import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { EST_OC, fd, Pill, pesos, useProveedores } from './comun'

interface OC { id: number; fecha: string; proveedor: string; proveedor_id: number; solicitud_id: number | null; estado: string; neto: number; total: number; renglones: number }

// Órdenes de compra: lo pedido a cada proveedor, qué se recibió y cuánto sale.
export default function AdmOrdenes() {
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const proveedores = useProveedores(true)
  const [ver, setVer] = useState('pendientes')
  const [prov, setProv] = useState('')
  const [lista, setLista] = useState<OC[] | null>(null)
  useEffect(() => {
    setLista(null)
    let q = supabase.from('adm_ordenes_compra_vista').select('*').order('fecha', { ascending: false }).order('id', { ascending: false }).limit(300)
    if (ver === 'pendientes') q = q.in('estado', ['emitida', 'recibida_parcial'])
    else if (ver !== 'todas') q = q.eq('estado', ver)
    if (prov) q = q.eq('proveedor_id', Number(prov))
    q.then(({ data }) => setLista((data ?? []) as OC[]))
  }, [ver, prov])
  return (
    <>
      <h1>Órdenes de compra</h1>
      <p className="sub">Lo que se le pidió a cada proveedor y qué falta recibir.</p>
      <div className="bar">
        {puedeEditar && <button className="pri" onClick={() => nav('/administracion/ordenes/nueva')}>Nueva orden de compra</button>}
        <select value={ver} onChange={(e) => setVer(e.target.value)} aria-label="Qué órdenes ver">
          <option value="pendientes">Por recibir</option><option value="recibida">Recibidas</option><option value="anulada">Anuladas</option><option value="todas">Todas</option></select>
        <select value={prov} onChange={(e) => setProv(e.target.value)} aria-label="Proveedor"><option value="">Todos los proveedores</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
      </div>
      <div className="card tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !lista.length ? <p className="muted">No hay órdenes con este filtro.</p> : (
          <table><thead><tr><th>Nº</th><th>Fecha</th><th>Proveedor</th><th>Solicitud</th><th>Estado</th><th className="n">Total con IVA</th></tr></thead>
            <tbody>{lista.map((o) => (
              <tr key={o.id} className="fila" onClick={() => nav(`/administracion/ordenes/${o.id}`)}>
                <td>{o.id}</td><td className="nw">{fd(o.fecha)}</td><td><b>{o.proveedor}</b><br /><span className="small muted">{o.renglones} renglones</span></td>
                <td>{o.solicitud_id ? `Nº ${o.solicitud_id}` : '—'}</td><td><Pill e={o.estado} mapa={EST_OC} /></td><td className="n">{pesos(o.total)}</td></tr>))}
            </tbody></table>)}
      </div>
    </>
  )
}
