import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { invocar, supabase } from '../../lib/supabase'
import { Aviso, CBTE, cuitF, fd, nroCbte, pesos } from './comun'

interface Fact { id: number; liquidacion_id: number | null; tipo_cbte: number; punto_venta: number; numero: number; fecha: string; cliente_nombre: string; cliente_cuit: string | null
  total: number; cae: string | null; cae_vto: string | null; ambiente: string; estado: string; observaciones: string | null }

// Facturas electrónicas emitidas (y notas de crédito), con el estado de la conexión con ARCA.
export default function AdmFacturas() {
  const nav = useNavigate()
  const { perfil } = useAuth()
  const [lista, setLista] = useState<Fact[] | null>(null)
  const [verPruebas, setVerPruebas] = useState(false)
  const [buscar, setBuscar] = useState('')
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})
  const [probando, setProbando] = useState(false)
  const [config, setConfig] = useState<Record<string, string>>({})

  useEffect(() => {
    let q = supabase.from('adm_facturas').select('id, liquidacion_id, tipo_cbte, punto_venta, numero, fecha, cliente_nombre, cliente_cuit, total, cae, cae_vto, ambiente, estado, observaciones')
      .order('id', { ascending: false }).limit(300)
    if (!verPruebas) q = q.eq('ambiente', 'produccion')
    q.then(({ data }) => setLista((data ?? []) as Fact[]))
    supabase.from('parametros').select('clave, valor').like('clave', 'fact_%').then(({ data }) => setConfig(Object.fromEntries((data ?? []).map((p) => [p.clave, String(p.valor ?? '')]))))
  }, [verPruebas])

  async function probar() {
    setProbando(true); setMsg({})
    const { data, error } = await invocar<{ mensaje: string }>('facturar', { accion: 'probar' })
    setProbando(false)
    setMsg(error ? { error } : { ok: data?.mensaje ?? 'Conexión correcta.' })
  }
  const vis = (lista ?? []).filter((f) => `${f.cliente_nombre} ${f.cliente_cuit ?? ''} ${f.numero}`.toLowerCase().includes(buscar.toLowerCase()))
  const faltan = [!config.fact_cuit && 'CUIT de Serco', !config.fact_punto_venta && 'punto de venta', !config.fact_domicilio && 'domicilio', !config.fact_inicio_actividades && 'inicio de actividades'].filter(Boolean)
  return (
    <>
      <h1>Facturas emitidas</h1>
      <p className="sub">Facturas y notas de crédito electrónicas autorizadas por ARCA.</p>
      <section className="card stack">
        <div className="bar" style={{ margin: 0 }}>
          <b>ARCA:</b> {config.fact_ambiente === 'produccion' ? <span className="pill ok">Producción</span> : <span className="ambiente-prueba">Homologación (pruebas: los comprobantes no valen)</span>}
          <span className="small muted">Punto de venta {config.fact_punto_venta || '—'} · CUIT {cuitF(config.fact_cuit) || '—'}</span>
          <button onClick={probar} disabled={probando}>{probando ? 'Probando…' : 'Probar la conexión con ARCA'}</button>
          {perfil?.rol === 'admin' && <Link to="/configuracion" className="small">Datos de facturación (Configuración → Parámetros)</Link>}
        </div>
        {faltan.length > 0 && <p className="aviso haz">Falta cargar en Configuración → Parámetros: {faltan.join(', ')}.</p>}
        <Aviso {...msg} />
      </section>
      <div className="bar mt">
        <input placeholder="Buscar cliente, CUIT o número" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <label className="small"><input type="checkbox" checked={verPruebas} onChange={(e) => setVerPruebas(e.target.checked)} /> Ver también las de prueba (homologación) y las rechazadas</label>
      </div>
      <div className="card tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !vis.length ? <p className="muted">No hay comprobantes{verPruebas ? '' : ' de producción todavía'}.</p> : (
          <table><thead><tr><th>Comprobante</th><th>Fecha</th><th>Cliente</th><th>CAE</th><th className="n">Total</th></tr></thead>
            <tbody>{vis.map((f) => (
              <tr key={f.id} className="fila" onClick={() => f.estado === 'autorizada' ? nav(`/administracion/facturas/${f.id}/imprimir`) : f.liquidacion_id && nav(`/administracion/facturacion/${f.liquidacion_id}`)}>
                <td className="nw"><b>{CBTE[f.tipo_cbte]} {nroCbte(f.punto_venta, f.numero)}</b>{f.ambiente !== 'produccion' && <> <span className="pill haz">Prueba</span></>}{f.estado !== 'autorizada' && <> <span className="pill bad">Rechazada</span></>}</td>
                <td className="nw">{fd(f.fecha)}</td><td>{f.cliente_nombre}<br /><span className="small muted">{cuitF(f.cliente_cuit)}</span></td>
                <td className="small">{f.cae ?? f.observaciones ?? '—'}{f.cae_vto && <><br /><span className="muted">vence {fd(f.cae_vto)}</span></>}</td>
                <td className="n">{[3, 8, 13].includes(f.tipo_cbte) ? '−' : ''}{pesos(f.total)}</td></tr>))}
            </tbody></table>)}
      </div>
    </>
  )
}
