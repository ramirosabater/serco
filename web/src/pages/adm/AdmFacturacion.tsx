import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { avisarCambio, Aviso, BuscarCliente, cant, CBTE, CONDICION_IVA, cuitF, EST_LIQ, fd, hoyAR, mesAnterior, nroCbte, Pill, pesos, rangoMes, textoError, type Cliente } from './comun'

interface Previa { manifiestos: { id: number; numero: string; fecha: string }[]; items: { concepto: string; descripcion: string; cantidad: number; unidad: string; precio_unitario: number | null; importe: number }[]; alicuota_iva: number; sin_precio: number }
interface Liq { id: number; generador_id: number; cliente: string; cliente_cuit: string | null; desde: string; hasta: string; estado: string; total: number; manifiestos: number
  factura_id: number | null; tipo_cbte: number | null; punto_venta: number | null; factura_numero: number | null; ambiente: string | null }
interface SinLiq { generador_id: number; cliente: string; manifiestos: number; primero: string; ultimo: string }

// Facturación de los retiros: se arma la liquidación de un cliente por período (los manifiestos sin liquidar,
// con los precios de la lista), se guarda y después se emite la factura electrónica.
export default function AdmFacturacion() {
  const nav = useNavigate()
  const [qs] = useSearchParams()
  const { puedeEditar } = useAuth()
  const [mes, setMes] = useState(mesAnterior(hoyAR()))
  const [desde, setDesde] = useState<string>(rangoMes(mesAnterior(hoyAR()))[0])
  const [hasta, setHasta] = useState<string>(rangoMes(mesAnterior(hoyAR()))[1])
  const [cliente, setCliente] = useState<Cliente | null>(null)
  const [previa, setPrevia] = useState<Previa | null>(null)
  const [lista, setLista] = useState<Liq[] | null>(null)
  const [sinLiq, setSinLiq] = useState<SinLiq[] | null>(null)
  const [ver, setVer] = useState('activas')
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})
  const [guardando, setGuardando] = useState(false)

  useEffect(() => { const [d, h] = rangoMes(mes); setDesde(d); setHasta(h) }, [mes])
  useEffect(() => {
    const id = Number(qs.get('cliente'))
    if (id) supabase.from('generadores').select('id, nombre, cuit, condicion_iva').eq('id', id).maybeSingle().then(({ data }) => setCliente(data as Cliente | null))
  }, [qs])
  useEffect(() => { setPrevia(null) }, [cliente, desde, hasta])
  const cargar = () => {
    let q = supabase.from('adm_liquidaciones_vista').select('*').order('id', { ascending: false }).limit(200)
    if (ver === 'activas') q = q.in('estado', ['borrador', 'emitiendo'])
    else if (ver !== 'todas') q = q.eq('estado', ver)
    q.then(({ data }) => setLista((data ?? []) as Liq[]))
    supabase.rpc('adm_sin_liquidar', { p_desde: desde, p_hasta: hasta }).then(({ data }) => setSinLiq((data ?? []) as SinLiq[]))
  }
  useEffect(cargar, [ver, desde, hasta]) // eslint-disable-line react-hooks/exhaustive-deps

  async function verPrevia() {
    if (!cliente) return
    setMsg({})
    const { data, error } = await supabase.rpc('adm_liquidacion_previa', { p_generador: cliente.id, p_desde: desde, p_hasta: hasta })
    if (error) setMsg({ error: textoError(error.message) }); else setPrevia(data as Previa)
  }
  async function guardar() {
    if (!cliente) return
    setGuardando(true); setMsg({})
    const { data, error } = await supabase.rpc('adm_guardar_liquidacion', { p_generador: cliente.id, p_desde: desde, p_hasta: hasta })
    setGuardando(false)
    if (error) { setMsg({ error: textoError(error.message) }); return }
    avisarCambio(); nav(`/administracion/facturacion/${data}`)
  }

  const neto = (previa?.items ?? []).reduce((s, i) => s + Number(i.importe), 0)
  const iva = Math.round(neto * (previa?.alicuota_iva ?? 21)) / 100
  return (
    <>
      <h1>Facturación de los retiros</h1>
      <p className="sub">Elegí el cliente y el período: el sistema junta los manifiestos sin facturar y les pone los precios de la lista.</p>
      <Aviso {...msg} />
      {puedeEditar && <section className="card stack">
        <h2 style={{ margin: 0 }}>Armar una liquidación</h2>
        <div className="campos">
          <BuscarCliente valor={cliente} cambiar={setCliente} />
          <label className="campo">Mes<input type="month" value={mes} onChange={(e) => setMes(e.target.value)} /></label>
          <label className="campo">Desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
          <label className="campo">Hasta<input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        </div>
        {cliente && <span className="small muted">{CONDICION_IVA[cliente.condicion_iva ?? 'RI']} · CUIT {cuitF(cliente.cuit)} → {cliente.condicion_iva === 'EX' || cliente.condicion_iva === 'CF' ? 'Factura B' : 'Factura A'}</span>}
        <div className="bar"><button className="pri" disabled={!cliente} onClick={verPrevia}>Ver qué se factura</button></div>
        {previa && <>
          {!previa.items.length ? <p className="aviso haz">No hay manifiestos sin liquidar de {cliente?.nombre} entre el {fd(desde)} y el {fd(hasta)}, ni abono mensual.</p> : <>
            <div className="tw"><table className="compacta">
              <thead><tr><th>Concepto</th><th className="n">Cantidad</th><th className="n">Precio unitario</th><th className="n">Importe</th></tr></thead>
              <tbody>{previa.items.map((i, k) => (
                <tr key={k}><td>{i.descripcion}</td><td className="n">{cant(i.cantidad)} {i.unidad === 'KGS' ? 'kg' : i.unidad === 'LTS' ? 'l' : i.unidad}</td>
                  <td className="n">{i.precio_unitario == null ? <span className="pill bad">Sin precio</span> : pesos(i.precio_unitario)}</td><td className="n">{pesos(i.importe)}</td></tr>))}
              </tbody></table></div>
            <table className="compacta totales"><tbody>
              <tr><td>Neto</td><td className="n">{pesos(neto)}</td></tr><tr><td>IVA {previa.alicuota_iva} %</td><td className="n">{pesos(iva)}</td></tr>
              <tr><td><b>Total</b></td><td className="n"><b>{pesos(neto + iva)}</b></td></tr></tbody></table>
            <details><summary className="small">{previa.manifiestos.length} manifiestos</summary>
              <p className="small">{previa.manifiestos.map((m) => <span key={m.id}><Link to={`/manifiestos/${m.id}`}>{m.numero}</Link> ({fd(m.fecha)}) · </span>)}</p></details>
            {previa.sin_precio > 0 ? <p className="aviso bad">Hay {previa.sin_precio} renglones sin precio. Cargalos en <Link to="/administracion/precios">Precios</Link> (lista general o especial del cliente) y volvé a tocar "Ver qué se factura".</p>
              : <div className="bar"><button className="pri" disabled={guardando} onClick={guardar}>Guardar la liquidación</button>
                <span className="small muted">Queda en borrador: la podés revisar antes de emitir la factura.</span></div>}
          </>}
        </>}
      </section>}

      <section className="card mt tw">
        <h2>Retiros sin facturar del {fd(desde)} al {fd(hasta)}</h2>
        {sinLiq === null ? <p className="cargando">Cargando…</p> : !sinLiq.length ? <p className="muted">Todos los retiros de ese período están liquidados.</p> : (
          <table className="compacta"><tbody>{sinLiq.map((s) => (
            <tr key={s.generador_id}><td><b>{s.cliente}</b></td><td className="n">{s.manifiestos} retiros</td><td className="nw small muted">{fd(s.primero)} al {fd(s.ultimo)}</td>
              <td className="n">{puedeEditar && <button className="small" onClick={() => { supabase.from('generadores').select('id, nombre, cuit, condicion_iva').eq('id', s.generador_id).maybeSingle().then(({ data }) => setCliente(data as Cliente)); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Liquidar</button>}</td></tr>))}
          </tbody></table>)}
      </section>

      <section className="card mt tw">
        <div className="bar" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Liquidaciones</h2>
          <select value={ver} onChange={(e) => setVer(e.target.value)} aria-label="Qué liquidaciones ver"><option value="activas">Sin facturar</option><option value="facturada">Facturadas</option><option value="anulada">Anuladas</option><option value="todas">Todas</option></select></div>
        {lista === null ? <p className="cargando">Cargando…</p> : !lista.length ? <p className="muted">No hay liquidaciones con este filtro.</p> : (
          <table><thead><tr><th>Nº</th><th>Cliente</th><th>Período</th><th className="n">Retiros</th><th>Estado</th><th>Factura</th><th className="n">Total</th></tr></thead>
            <tbody>{lista.map((l) => (
              <tr key={l.id} className="fila" onClick={() => nav(`/administracion/facturacion/${l.id}`)}>
                <td>{l.id}</td><td><b>{l.cliente}</b></td><td className="nw">{fd(l.desde)} al {fd(l.hasta)}</td><td className="n">{l.manifiestos}</td>
                <td><Pill e={l.estado} mapa={EST_LIQ} /></td>
                <td className="nw">{l.factura_id ? <>{CBTE[l.tipo_cbte!]} {nroCbte(l.punto_venta!, l.factura_numero)}{l.ambiente !== 'produccion' && <> <span className="pill haz">Prueba</span></>}</> : '—'}</td>
                <td className="n">{pesos(l.total)}</td></tr>))}
            </tbody></table>)}
      </section>
    </>
  )
}
