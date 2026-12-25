import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { CBTE, cuitF, EST_SOLICITUD, fd, hoyAR, mesAnterior, nroCbte, Pill, pesos, rangoMes, useAprueba } from './comun'

interface Sol { id: number; fecha: string; area: string; motivo: string; urgencia: string; estado: string }
interface FactProv { id: number; proveedor: string; proveedor_id: number; tipo: string; punto_venta: number | null; numero: number | null; vencimiento: string | null; saldo: number; estado: string }
interface SinLiq { generador_id: number; cliente: string; manifiestos: number; primero: string; ultimo: string }

// Tablero de administración: qué aprobar, qué pagar y qué falta facturar.
export default function AdmTablero() {
  const nav = useNavigate()
  const aprueba = useAprueba()
  const hoy = hoyAR()
  const mesAnt = mesAnterior(hoy)
  const [sol, setSol] = useState<Sol[]>([])
  const [porPagar, setPorPagar] = useState<FactProv[]>([])
  const [deuda, setDeuda] = useState(0)
  const [sinLiq, setSinLiq] = useState<SinLiq[] | null>(null)
  const [facturado, setFacturado] = useState({ mes: 0, cant: 0 })
  const [porRecibir, setPorRecibir] = useState(0)
  const [cobrar, setCobrar] = useState({ saldo: 0, vencido: 0 })

  useEffect(() => {
    supabase.from('adm_solicitudes').select('id, fecha, area, motivo, urgencia, estado').in('estado', aprueba ? ['pendiente', 'aprobada'] : ['aprobada', 'pendiente']).order('urgencia', { ascending: false }).order('fecha').limit(10)
      .then(({ data }) => setSol((data ?? []) as Sol[]))
    const en7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)
    supabase.from('adm_facturas_proveedor_saldo').select('id, proveedor, proveedor_id, tipo, punto_venta, numero, vencimiento, saldo, estado').gt('saldo', 0.01).lte('vencimiento', en7).order('vencimiento').limit(12)
      .then(({ data }) => setPorPagar((data ?? []) as FactProv[]))
    supabase.from('adm_cuenta_proveedores').select('saldo').then(({ data }) => setDeuda((data ?? []).reduce((s, x) => s + Number(x.saldo), 0)))
    supabase.from('adm_cuenta_clientes').select('saldo, vencido').then(({ data }) => setCobrar((data ?? []).reduce((a, x) => ({ saldo: a.saldo + Math.max(Number(x.saldo), 0), vencido: a.vencido + Number(x.vencido) }), { saldo: 0, vencido: 0 })))
    supabase.from('adm_ordenes_compra').select('id', { count: 'exact', head: true }).in('estado', ['emitida', 'recibida_parcial']).then(({ count }) => setPorRecibir(count ?? 0))
    const [d] = rangoMes(hoy.slice(0, 7))
    supabase.from('adm_facturas').select('tipo_cbte, total').eq('estado', 'autorizada').eq('ambiente', 'produccion').gte('fecha', d).then(({ data }) => {
      let t = 0, c = 0
      for (const f of data ?? []) { const nc = [3, 8, 13].includes(f.tipo_cbte); t += (nc ? -1 : 1) * Number(f.total); if (!nc) c++ }
      setFacturado({ mes: t, cant: c })
    })
    const [d0] = rangoMes(mesAnt), [, h1] = rangoMes(hoy.slice(0, 7))
    supabase.rpc('adm_sin_liquidar', { p_desde: d0, p_hasta: h1 }).then(({ data }) => setSinLiq((data ?? []) as SinLiq[]))
  }, [aprueba, hoy, mesAnt])

  const vencidas = porPagar.filter((f) => f.estado === 'vencida')
  return (
    <>
      <h1>Administración</h1>
      <p className="sub">Compras por aprobar, pagos que vencen, lo que hay que cobrar y los retiros que falta facturar.</p>
      <div className="grid k5">
        <Link to="/administracion/solicitudes" className={`card kpi ${aprueba && sol.some((s) => s.estado === 'pendiente') ? 'alerta' : ''}`}>
          <div className="v">{sol.filter((s) => s.estado === (aprueba ? 'pendiente' : 'aprobada')).length}</div>
          <div className="l">{aprueba ? 'solicitudes de compra por aprobar' : 'solicitudes aprobadas para comprar'}</div></Link>
        <Link to="/administracion/ordenes" className="card kpi"><div className="v">{porRecibir}</div><div className="l">órdenes de compra por recibir</div></Link>
        <Link to="/administracion/proveedores" className={`card kpi ${vencidas.length ? 'alerta' : ''}`}><div className="v">{pesos(deuda)}</div><div className="l">se les debe a proveedores{vencidas.length ? ` · ${vencidas.length} facturas vencidas` : ''}</div></Link>
        <Link to="/administracion/cobranzas" className={`card kpi ${cobrar.vencido > 0.01 ? 'alerta' : ''}`}><div className="v">{pesos(cobrar.saldo)}</div><div className="l">a cobrar de clientes{cobrar.vencido > 0.01 ? ` · ${pesos(cobrar.vencido)} vencido` : ''}</div></Link>
        <Link to="/administracion/facturas" className="card kpi"><div className="v">{pesos(facturado.mes)}</div><div className="l">facturado este mes ({facturado.cant} facturas)</div></Link>
      </div>

      <div className="grid c2 mt">
        <section className="card">
          <h2>Retiros sin facturar ({mesAnt.slice(5)}/{mesAnt.slice(0, 4)} y este mes)</h2>
          {sinLiq === null ? <p className="cargando">Cargando…</p> : !sinLiq.length ? <p className="muted">Todos los retiros de esos meses están liquidados.</p> : (
            <div className="tw"><table className="compacta"><tbody>{sinLiq.slice(0, 12).map((s) => (
              <tr key={s.generador_id}><td><b>{s.cliente}</b><br /><span className="small muted">{fd(s.primero)} al {fd(s.ultimo)}</span></td>
                <td className="n">{s.manifiestos} retiros</td>
                <td className="n"><button className="small" onClick={() => nav(`/administracion/facturacion?cliente=${s.generador_id}`)}>Liquidar</button></td></tr>))}
            </tbody></table></div>)}
          {sinLiq && sinLiq.length > 12 && <p className="small muted">y {sinLiq.length - 12} clientes más.</p>}
        </section>

        <section className="card">
          <h2>Pagos vencidos y de los próximos 7 días</h2>
          {!porPagar.length ? <p className="muted">No hay facturas de proveedores por vencer.</p> : (
            <div className="tw"><table className="compacta"><tbody>{porPagar.map((f) => (
              <tr key={f.id} className="fila" onClick={() => nav(`/administracion/proveedores/${f.proveedor_id}`)}>
                <td><b>{f.proveedor}</b><br /><span className="small muted">Factura {f.tipo} {f.punto_venta != null ? nroCbte(f.punto_venta, f.numero) : ''}</span></td>
                <td className="nw">{fd(f.vencimiento)}<br />{f.estado === 'vencida' ? <span className="pill bad">Vencida</span> : <span className="small muted">vence</span>}</td>
                <td className="n">{pesos(f.saldo)}</td></tr>))}
            </tbody></table></div>)}
        </section>

        <section className="card">
          <h2>Solicitudes de compra</h2>
          {!sol.length ? <p className="muted">No hay solicitudes pendientes.</p> : (
            <div className="tw"><table className="compacta"><tbody>{sol.map((s) => (
              <tr key={s.id} className="fila" onClick={() => nav(`/administracion/solicitudes?ver=${s.id}`)}>
                <td className="nw">Nº {s.id}<br /><span className="small muted">{fd(s.fecha)}</span></td>
                <td>{s.motivo}{s.urgencia === 'urgente' && <> <span className="pill bad">Urgente</span></>}</td>
                <td className="n"><Pill e={s.estado} mapa={EST_SOLICITUD} /></td></tr>))}
            </tbody></table></div>)}
          <p className="mt"><Link to="/administracion/solicitudes?nueva=1"><button>Nueva solicitud</button></Link></p>
        </section>

        <UltimasFacturas />
      </div>
    </>
  )
}

function UltimasFacturas() {
  const [f, setF] = useState<{ id: number; tipo_cbte: number; punto_venta: number; numero: number; fecha: string; cliente_nombre: string; cliente_cuit: string | null; total: number; ambiente: string }[]>([])
  useEffect(() => { supabase.from('adm_facturas').select('id, tipo_cbte, punto_venta, numero, fecha, cliente_nombre, cliente_cuit, total, ambiente').eq('estado', 'autorizada').order('id', { ascending: false }).limit(8).then(({ data }) => setF(data ?? [])) }, [])
  return (
    <section className="card">
      <h2>Últimas facturas emitidas</h2>
      {!f.length ? <p className="muted">Todavía no se emitieron facturas.</p> : (
        <div className="tw"><table className="compacta"><tbody>{f.map((x) => (
          <tr key={x.id}><td className="nw"><Link to={`/administracion/facturas/${x.id}/imprimir`}>{CBTE[x.tipo_cbte]} {nroCbte(x.punto_venta, x.numero)}</Link>
            {x.ambiente !== 'produccion' && <> <span className="pill haz">Prueba</span></>}<br /><span className="small muted">{fd(x.fecha)}</span></td>
            <td>{x.cliente_nombre}<br /><span className="small muted">{cuitF(x.cliente_cuit)}</span></td><td className="n">{pesos(x.total)}</td></tr>))}
        </tbody></table></div>)}
    </section>)
}
