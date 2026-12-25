import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { cuitF, fd, pesos } from './comun'

export interface CuentaCliente {
  generador_id: number; nombre: string; cuit: string | null; email: string | null; telefono: string | null; condicion_iva: string | null
  facturado: number; cobrado: number; saldo: number; vencido: number; a_cuenta: number; dias_mas_vieja: number | null
  proximo_vencimiento: string | null; ultima_factura: string | null; ultimo_cobro: string | null; facturas_pendientes: number; ultimo_aviso: string | null
}
interface Cobro { id: number; generador_id: number; cliente: string; fecha: string; punto_venta: number; numero: number; total: number; retenciones: number; a_cuenta: number; anulado: boolean; medios: string | null }

export const nroRecibo = (pv: number, n: number) => `${String(pv).padStart(4, '0')}-${String(n).padStart(8, '0')}`

// Cobranzas: lo que debe cada cliente, lo vencido y los últimos recibos.
export default function AdmCobranzas() {
  const nav = useNavigate()
  const [lista, setLista] = useState<CuentaCliente[] | null>(null)
  const [cobros, setCobros] = useState<Cobro[]>([])
  const [ver, setVer] = useState<'deben' | 'vencidos' | 'todos'>('deben')
  const [buscar, setBuscar] = useState('')
  const [ambiente, setAmbiente] = useState('')

  useEffect(() => {
    supabase.from('adm_cuenta_clientes').select('*').order('vencido', { ascending: false }).order('saldo', { ascending: false })
      .then(({ data }) => setLista((data ?? []) as CuentaCliente[]))
    supabase.from('adm_cobros_vista').select('id, generador_id, cliente, fecha, punto_venta, numero, total, retenciones, a_cuenta, anulado, medios').order('id', { ascending: false }).limit(15)
      .then(({ data }) => setCobros((data ?? []) as Cobro[]))
    supabase.from('parametros').select('valor').eq('clave', 'fact_ambiente').maybeSingle().then(({ data }) => setAmbiente(String(data?.valor ?? '')))
  }, [])

  const vis = useMemo(() => (lista ?? []).filter((c) =>
    (ver === 'todos' || (ver === 'vencidos' ? c.vencido > 0.01 : Math.abs(c.saldo) > 0.01))
    && `${c.nombre} ${c.cuit ?? ''}`.toLowerCase().includes(buscar.toLowerCase())), [lista, ver, buscar])
  const tot = (lista ?? []).reduce((a, c) => ({ saldo: a.saldo + Math.max(Number(c.saldo), 0), vencido: a.vencido + Number(c.vencido), n: a.n + (c.vencido > 0.01 ? 1 : 0) }), { saldo: 0, vencido: 0, n: 0 })

  return (
    <>
      <h1>Cobranzas</h1>
      <p className="sub">Cuenta corriente de cada cliente: facturas, recibos, retenciones y lo vencido.</p>
      {ambiente && ambiente !== 'produccion' && <p className="aviso haz">La facturación está en <b>homologación</b>: acá se ven las facturas de prueba. Cuando pase a producción, la cuenta arranca solo con las facturas de verdad.</p>}
      <div className="grid k3">
        <div className="card kpi"><div className="v">{pesos(tot.saldo)}</div><div className="l">a cobrar de clientes</div></div>
        <div className={`card kpi ${tot.vencido > 0 ? 'alerta' : ''}`}><div className="v">{pesos(tot.vencido)}</div><div className="l">vencido · {tot.n} {tot.n === 1 ? 'cliente' : 'clientes'}</div></div>
        <div className="card kpi"><div className="v">{pesos(cobros.filter((c) => !c.anulado && c.fecha.slice(0, 7) === new Date().toISOString().slice(0, 7)).reduce((a, c) => a + Number(c.total), 0))}</div><div className="l">cobrado este mes</div></div>
      </div>
      <div className="bar mt">
        <input placeholder="Buscar cliente o CUIT" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <select value={ver} onChange={(e) => setVer(e.target.value as typeof ver)} aria-label="Qué clientes ver">
          <option value="deben">Con saldo</option><option value="vencidos">Con facturas vencidas</option><option value="todos">Todos los que tienen movimientos</option>
        </select>
      </div>
      <div className="card tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !vis.length ? <p className="muted">{lista.length ? 'Ningún cliente con ese filtro.' : 'Todavía no hay facturas emitidas.'}</p> : (
          <table>
            <thead><tr><th>Cliente</th><th className="n">Saldo</th><th className="n">Vencido</th><th>Más vieja</th><th>Próximo vencimiento</th><th>Último cobro</th><th>Último aviso</th></tr></thead>
            <tbody>{vis.map((c) => (
              <tr key={c.generador_id} className="fila" onClick={() => nav(`/administracion/cobranzas/${c.generador_id}`)}>
                <td><b>{c.nombre}</b><br /><span className="small muted">{cuitF(c.cuit)}</span></td>
                <td className="n">{c.saldo < -0.01 ? <span className="pill ok">a favor {pesos(-c.saldo)}</span> : pesos(c.saldo)}</td>
                <td className="n">{c.vencido > 0.01 ? <b className="txt-bad">{pesos(c.vencido)}</b> : '—'}</td>
                <td className="nw">{c.dias_mas_vieja ? `${c.dias_mas_vieja} días` : '—'}</td>
                <td className="nw">{fd(c.proximo_vencimiento)}</td>
                <td className="nw">{fd(c.ultimo_cobro)}</td>
                <td className="nw small">{c.ultimo_aviso ? fd(c.ultimo_aviso.slice(0, 10)) : '—'}</td>
              </tr>))}
            </tbody>
          </table>)}
      </div>
      <section className="card mt">
        <h2>Últimos recibos</h2>
        {!cobros.length ? <p className="muted">Todavía no se registraron cobros. Se cargan desde la cuenta de cada cliente.</p> : (
          <div className="tw"><table className="compacta"><tbody>{cobros.map((c) => (
            <tr key={c.id}>
              <td className="nw"><Link to={`/administracion/recibos/${c.id}/imprimir`}>Recibo {nroRecibo(c.punto_venta, c.numero)}</Link>{c.anulado && <> <span className="pill">Anulado</span></>}<br /><span className="small muted">{fd(c.fecha)}</span></td>
              <td><Link to={`/administracion/cobranzas/${c.generador_id}`}>{c.cliente}</Link><br /><span className="small muted">{c.medios}{Number(c.retenciones) > 0 ? ` · retenciones ${pesos(c.retenciones)}` : ''}</span></td>
              <td className="n">{pesos(c.total)}{Number(c.a_cuenta) > 0.01 && !c.anulado && <><br /><span className="small muted">a cuenta {pesos(c.a_cuenta)}</span></>}</td>
            </tr>))}</tbody></table></div>)}
      </section>
    </>
  )
}
