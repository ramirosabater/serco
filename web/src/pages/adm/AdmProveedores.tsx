import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { cuitF, fd, pesos } from './comun'
import { FormProveedor } from './AdmProveedor'

interface Cuenta { proveedor_id: number; nombre: string; cuit: string | null; rubro: string | null; facturado: number; pagado: number; saldo: number; vencido: number; proximo_vencimiento: string | null }

// Proveedores con su cuenta corriente: cuánto se les facturó, cuánto se pagó y cuánto se debe.
export default function AdmProveedores() {
  const nav = useNavigate()
  const [qs] = useSearchParams()
  const { puedeEditar } = useAuth()
  const [lista, setLista] = useState<Cuenta[] | null>(null)
  const [buscar, setBuscar] = useState('')
  const [soloDeuda, setSoloDeuda] = useState(false)
  const [nuevo, setNuevo] = useState(qs.get('nuevo') === '1')
  const cargar = () => supabase.from('adm_cuenta_proveedores').select('*').order('nombre').then(({ data }) => setLista((data ?? []) as Cuenta[]))
  useEffect(() => { cargar() }, [])
  const vis = (lista ?? []).filter((c) => (!soloDeuda || Number(c.saldo) > 0.01) && `${c.nombre} ${c.cuit ?? ''} ${c.rubro ?? ''}`.toLowerCase().includes(buscar.toLowerCase()))
  const total = vis.reduce((s, c) => s + Number(c.saldo), 0), vencido = vis.reduce((s, c) => s + Number(c.vencido), 0)
  return (
    <>
      <h1>Proveedores y pagos</h1>
      <p className="sub">Se debe <b>{pesos(total)}</b>{vencido > 0 ? <>, de lo que <b style={{ color: 'var(--bad)' }}>{pesos(vencido)}</b> está vencido</> : null}.</p>
      <div className="bar">
        {puedeEditar && <button className="pri" onClick={() => setNuevo(!nuevo)}>Nuevo proveedor</button>}
        <input placeholder="Buscar proveedor, CUIT o rubro" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <label className="small"><input type="checkbox" checked={soloDeuda} onChange={(e) => setSoloDeuda(e.target.checked)} /> Solo a los que se les debe</label>
      </div>
      {nuevo && <FormProveedor p={null} listo={(id) => { setNuevo(false); if (id) nav(`/administracion/proveedores/${id}`); else cargar() }} />}
      <div className="card mt tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !vis.length ? <p className="muted">No hay proveedores con ese filtro.</p> : (
          <table><thead><tr><th>Proveedor</th><th>Rubro</th><th className="n">Facturado</th><th className="n">Pagado</th><th className="n">Saldo</th><th>Próximo vencimiento</th></tr></thead>
            <tbody>{vis.map((c) => (
              <tr key={c.proveedor_id} className="fila" onClick={() => nav(`/administracion/proveedores/${c.proveedor_id}`)}>
                <td><b>{c.nombre}</b><br /><span className="small muted">{cuitF(c.cuit)}</span></td><td>{c.rubro ?? '—'}</td>
                <td className="n">{pesos(c.facturado)}</td><td className="n">{pesos(c.pagado)}</td>
                <td className="n">{Number(c.vencido) > 0 ? <span className="pill bad">{pesos(c.saldo)}</span> : pesos(c.saldo)}</td>
                <td className="nw">{c.proximo_vencimiento ? fd(c.proximo_vencimiento) : '—'}</td></tr>))}
            </tbody></table>)}
      </div>
    </>
  )
}
