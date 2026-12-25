import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { invocar, supabase } from '../../lib/supabase'
import { Aviso, avisarCambio, CBTE, cuitF, fd, hoyAR, nroCbte, nu, pesos, textoError } from './comun'
import { nroRecibo, type CuentaCliente } from './AdmCobranzas'

interface Mov { fecha: string; tipo: 'factura' | 'nota_credito' | 'recibo'; comprobante: string; ref_id: number; debe: number; haber: number; saldo: number; detalle: string | null }
export interface FacturaSaldo { id: number; tipo_cbte: number; punto_venta: number; numero: number; fecha: string; vencimiento_pago: string | null; total: number; nc: number; cobrado: number; saldo: number; estado: string; dias_vencida: number | null }
interface Cobro { id: number; fecha: string; punto_venta: number; numero: number; total: number; retenciones: number; imputado: number; a_cuenta: number; anulado: boolean; anulado_motivo: string | null; medios: string | null; notas: string | null }

export const EST_FACT: Record<string, [string, string]> = { pendiente: ['', 'Pendiente'], parcial: ['haz', 'Cobrada en parte'], vencida: ['bad', 'Vencida'], cobrada: ['ok', 'Cobrada'], anulada: ['', 'Anulada con nota de crédito'] }
export const MEDIOS_COBRO: Record<string, string> = { transferencia: 'Transferencia', deposito: 'Depósito', cheque: 'Cheque', echeq: 'eCheq', efectivo: 'Efectivo', otro: 'Otro' }
export const RETENCIONES: Record<string, string> = { iibb: 'Ingresos brutos', ganancias: 'Ganancias', iva: 'IVA', suss: 'SUSS', otra: 'Otra' }

// Cuenta corriente de un cliente: movimientos con saldo, facturas pendientes, recibos y el cobro nuevo.
export default function AdmCuentaCliente() {
  const { id } = useParams()
  const gen = Number(id)
  const nav = useNavigate()
  const { puedeEditar } = useAuth()
  const [cuenta, setCuenta] = useState<CuentaCliente | null | undefined>(undefined)
  const [nombre, setNombre] = useState('')
  const [movs, setMovs] = useState<Mov[]>([])
  const [facturas, setFacturas] = useState<FacturaSaldo[]>([])
  const [cobros, setCobros] = useState<Cobro[]>([])
  const [nuevo, setNuevo] = useState(false)
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})
  const [enviando, setEnviando] = useState(false)
  const [ver, setVer] = useState(0)

  useEffect(() => {
    supabase.from('adm_cuenta_clientes').select('*').eq('generador_id', gen).maybeSingle().then(({ data }) => setCuenta(data as CuentaCliente | null))
    supabase.from('generadores').select('nombre').eq('id', gen).maybeSingle().then(({ data }) => setNombre(data?.nombre ?? ''))
    supabase.rpc('adm_cuenta_cliente', { p_generador: gen }).then(({ data }) => setMovs(((data ?? []) as Mov[]).reverse()))
    supabase.from('adm_facturas_saldo').select('id, tipo_cbte, punto_venta, numero, fecha, vencimiento_pago, total, nc, cobrado, saldo, estado, dias_vencida').eq('generador_id', gen).order('fecha', { ascending: false }).limit(200)
      .then(({ data }) => setFacturas((data ?? []) as FacturaSaldo[]))
    supabase.from('adm_cobros_vista').select('id, fecha, punto_venta, numero, total, retenciones, imputado, a_cuenta, anulado, anulado_motivo, medios, notas').eq('generador_id', gen).order('id', { ascending: false })
      .then(({ data }) => setCobros((data ?? []) as Cobro[]))
  }, [gen, ver])

  const pendientes = facturas.filter((f) => f.saldo > 0.01).sort((a, b) => String(a.vencimiento_pago).localeCompare(String(b.vencimiento_pago)))
  const recargar = (ok?: string) => { setVer((v) => v + 1); avisarCambio(); if (ok) setMsg({ ok }) }

  async function aplicar() {
    const { data, error } = await supabase.rpc('adm_aplicar_a_cuenta', { p_generador: gen })
    if (error) setMsg({ error: textoError(error.message) }); else recargar(`Se aplicaron ${pesos(Number(data))} del saldo a cuenta a las facturas pendientes.`)
  }
  async function anular(c: Cobro) {
    const motivo = window.prompt(`¿Por qué se anula el recibo ${nroRecibo(c.punto_venta, c.numero)}? (no se puede deshacer)`)
    if (!motivo?.trim()) return
    const { error } = await supabase.rpc('adm_anular_cobro', { p_id: c.id, p_motivo: motivo })
    if (error) setMsg({ error: textoError(error.message) }); else recargar('Recibo anulado. Las facturas que cancelaba vuelven a quedar pendientes.')
  }
  async function avisar(prueba: boolean) {
    setEnviando(true); setMsg({})
    const { data, error } = await invocar<{ cobranzas: string }>('avisos', { solo: 'cobranzas', generador_id: gen, prueba })
    setEnviando(false)
    if (error) setMsg({ error }); else recargar(data?.cobranzas ? data.cobranzas.charAt(0).toUpperCase() + data.cobranzas.slice(1) + '.' : 'Enviado.')
  }

  if (cuenta === undefined) return <p className="cargando">Cargando…</p>
  return (
    <>
      <p className="small"><Link to="/administracion/cobranzas">← Cobranzas</Link></p>
      <h1>{cuenta?.nombre ?? nombre}</h1>
      <p className="sub">{cuitF(cuenta?.cuit)}{cuenta?.email && <> · <a href={`mailto:${cuenta.email}`}>{cuenta.email}</a></>}{cuenta?.telefono && <> · {cuenta.telefono}</>}</p>
      <Aviso {...msg} />
      <div className="grid k4">
        <div className="card kpi"><div className="v">{cuenta && cuenta.saldo < -0.01 ? `a favor ${pesos(-cuenta.saldo)}` : pesos(cuenta?.saldo ?? 0)}</div><div className="l">saldo de la cuenta</div></div>
        <div className={`card kpi ${(cuenta?.vencido ?? 0) > 0.01 ? 'alerta' : ''}`}><div className="v">{pesos(cuenta?.vencido ?? 0)}</div><div className="l">vencido{cuenta?.dias_mas_vieja ? ` · la más vieja hace ${cuenta.dias_mas_vieja} días` : ''}</div></div>
        <div className="card kpi"><div className="v">{pesos(cuenta?.a_cuenta ?? 0)}</div><div className="l">cobrado a cuenta (sin imputar)</div></div>
        <div className="card kpi"><div className="v">{fd(cuenta?.ultimo_cobro)}</div><div className="l">último cobro</div></div>
      </div>
      {puedeEditar && (
        <div className="bar mt">
          <button className="pri" onClick={() => setNuevo(!nuevo)}>{nuevo ? 'Cerrar el cobro' : 'Registrar un cobro'}</button>
          {(cuenta?.a_cuenta ?? 0) > 0.01 && pendientes.length > 0 && <button onClick={aplicar}>Aplicar lo cobrado a cuenta a las facturas pendientes</button>}
          {(cuenta?.vencido ?? 0) > 0.01 && <>
            <button onClick={() => avisar(false)} disabled={enviando || !cuenta?.email} title={cuenta?.email ? `Le manda a ${cuenta.email} el detalle de lo vencido` : 'El cliente no tiene mail cargado (Altas → Generadores)'}>Mandarle el aviso de vencidas</button>
            <button className="link small" onClick={() => avisar(true)} disabled={enviando}>Mandármelo a mí para ver cómo llega</button>
          </>}
        </div>)}
      {nuevo && <RegistrarCobro generador={gen} pendientes={pendientes} listo={(r) => { setNuevo(false); if (r) { recargar(`Recibo ${nroRecibo(r.punto_venta, r.numero)} registrado por ${pesos(r.total)}.`); nav(`/administracion/recibos/${r.id}/imprimir`) } }} />}

      <div className="grid c2 mt">
        <section className="card">
          <h2>Facturas pendientes</h2>
          {!pendientes.length ? <p className="muted">No debe ninguna factura.</p> : (
            <div className="tw"><table className="compacta"><thead><tr><th>Comprobante</th><th>Vence</th><th className="n">Total</th><th className="n">Saldo</th></tr></thead>
              <tbody>{pendientes.map((f) => (
                <tr key={f.id}><td className="nw"><Link to={`/administracion/facturas/${f.id}/imprimir`}>{CBTE[f.tipo_cbte]} {nroCbte(f.punto_venta, f.numero)}</Link><br /><span className="small muted">{fd(f.fecha)}</span></td>
                  <td className="nw">{fd(f.vencimiento_pago)}{f.estado === 'vencida' && <><br /><span className="pill bad">hace {f.dias_vencida} días</span></>}</td>
                  <td className="n">{pesos(f.total)}</td><td className="n"><b>{pesos(f.saldo)}</b></td></tr>))}
              </tbody></table></div>)}
        </section>
        <section className="card">
          <h2>Recibos</h2>
          {!cobros.length ? <p className="muted">Todavía no hay cobros registrados.</p> : (
            <div className="tw"><table className="compacta"><tbody>{cobros.map((c) => (
              <tr key={c.id}>
                <td className="nw"><Link to={`/administracion/recibos/${c.id}/imprimir`}>Recibo {nroRecibo(c.punto_venta, c.numero)}</Link><br /><span className="small muted">{fd(c.fecha)} · {c.medios}</span>
                  {c.anulado && <><br /><span className="pill">Anulado</span> <span className="small muted">{c.anulado_motivo}</span></>}</td>
                <td className="n">{pesos(c.total)}{Number(c.retenciones) > 0 && <><br /><span className="small muted">con {pesos(c.retenciones)} de retenciones</span></>}
                  {!c.anulado && Number(c.a_cuenta) > 0.01 && <><br /><span className="small muted">a cuenta {pesos(c.a_cuenta)}</span></>}</td>
                <td className="n">{puedeEditar && !c.anulado && <button className="link small" onClick={() => anular(c)}>Anular</button>}</td>
              </tr>))}</tbody></table></div>)}
        </section>
      </div>

      <section className="card mt tw">
        <h2>Cuenta corriente</h2>
        {!movs.length ? <p className="muted">Sin movimientos.</p> : (
          <table className="compacta">
            <thead><tr><th>Fecha</th><th>Comprobante</th><th>Detalle</th><th className="n">Debe</th><th className="n">Haber</th><th className="n">Saldo</th></tr></thead>
            <tbody>{movs.map((m) => (
              <tr key={`${m.tipo}-${m.ref_id}`}>
                <td className="nw">{fd(m.fecha)}</td>
                <td className="nw"><Link to={m.tipo === 'recibo' ? `/administracion/recibos/${m.ref_id}/imprimir` : `/administracion/facturas/${m.ref_id}/imprimir`}>{m.comprobante}</Link></td>
                <td className="small muted">{m.detalle}</td>
                <td className="n">{Number(m.debe) ? pesos(m.debe) : ''}</td><td className="n">{Number(m.haber) ? pesos(m.haber) : ''}</td><td className="n"><b>{pesos(m.saldo)}</b></td>
              </tr>))}</tbody>
          </table>)}
      </section>
    </>
  )
}

interface Valor { medio: string; banco: string; referencia: string; fecha_pago: string; importe: string }
interface Ret { tipo: string; jurisdiccion: string; certificado: string; importe: string }
const valorVacio = (): Valor => ({ medio: 'transferencia', banco: '', referencia: '', fecha_pago: '', importe: '' })
const retVacia = (): Ret => ({ tipo: 'iibb', jurisdiccion: 'CHUBUT', certificado: '', importe: '' })
const n2 = (s: string) => Math.round((nu(s) ?? 0) * 100) / 100

/** Cobro nuevo: con qué pagó, qué le retuvieron y a qué facturas va. Propone imputar de la más vieja a la más nueva. */
function RegistrarCobro({ generador, pendientes, listo }: { generador: number; pendientes: FacturaSaldo[]; listo: (r?: { id: number; punto_venta: number; numero: number; total: number }) => void }) {
  const [fecha, setFecha] = useState(hoyAR())
  const [valores, setValores] = useState<Valor[]>([valorVacio()])
  const [rets, setRets] = useState<Ret[]>([])
  const [imput, setImput] = useState<Record<number, string>>({})
  const [tocado, setTocado] = useState(false)
  const [notas, setNotas] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const total = useMemo(() => valores.reduce((a, v) => a + n2(v.importe), 0) + rets.reduce((a, r) => a + n2(r.importe), 0), [valores, rets])
  // Mientras no toquen la imputación a mano, se reparte solo lo cobrado entre las facturas, de la más vieja
  useEffect(() => {
    if (tocado) return
    let libre = total; const r: Record<number, string> = {}
    for (const f of pendientes) { const x = Math.min(libre, Number(f.saldo)); if (x > 0.005) { r[f.id] = x.toFixed(2).replace('.', ','); libre -= x } }
    setImput(r)
  }, [total, pendientes, tocado])
  const imputado = Object.values(imput).reduce((a, s) => a + n2(s), 0)
  const setV = (k: number, c: Partial<Valor>) => setValores((l) => l.map((x, i) => (i === k ? { ...x, ...c } : x)))
  const setR = (k: number, c: Partial<Ret>) => setRets((l) => l.map((x, i) => (i === k ? { ...x, ...c } : x)))

  async function guardar(e: FormEvent) {
    e.preventDefault(); setError(null)
    if (total <= 0) { setError('Cargá el importe cobrado.'); return }
    if (imputado > total + 0.005) { setError('Se imputa más de lo que se cobró.'); return }
    setEnviando(true)
    const { data, error } = await supabase.rpc('adm_registrar_cobro', { p: {
      generador_id: generador, fecha, notas,
      valores: valores.filter((v) => n2(v.importe) > 0).map((v) => ({ ...v, importe: n2(v.importe), fecha_pago: v.fecha_pago || null })),
      retenciones: rets.filter((r) => n2(r.importe) > 0).map((r) => ({ ...r, importe: n2(r.importe) })),
      imputaciones: Object.entries(imput).filter(([, s]) => n2(s) > 0).map(([f, s]) => ({ factura_id: Number(f), importe: n2(s) })),
    } })
    setEnviando(false)
    if (error) setError(textoError(error.message)); else listo(data as { id: number; punto_venta: number; numero: number; total: number })
  }

  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>Cobro nuevo</h2>
      <Aviso error={error} />
      <label className="campo" style={{ maxWidth: 200 }}>Fecha<input type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>

      <h3>Con qué pagó</h3>
      {valores.map((v, k) => (
        <div className="campos fila-form" key={k}>
          <label className="campo">Medio<select value={v.medio} onChange={(e) => setV(k, { medio: e.target.value })}>{Object.entries(MEDIOS_COBRO).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
          {v.medio !== 'efectivo' && <label className="campo">Banco<input value={v.banco} onChange={(e) => setV(k, { banco: e.target.value })} /></label>}
          {v.medio !== 'efectivo' && <label className="campo">{['cheque', 'echeq'].includes(v.medio) ? 'Nº de cheque' : 'Nº de operación'}<input value={v.referencia} onChange={(e) => setV(k, { referencia: e.target.value })} /></label>}
          {['cheque', 'echeq'].includes(v.medio) && <label className="campo">Fecha de cobro<input type="date" value={v.fecha_pago} onChange={(e) => setV(k, { fecha_pago: e.target.value })} /></label>}
          <label className="campo">Importe<input inputMode="decimal" required={k === 0 && !rets.length} value={v.importe} onChange={(e) => setV(k, { importe: e.target.value })} placeholder="0,00" /></label>
          {valores.length > 1 && <button type="button" className="link small" onClick={() => setValores((l) => l.filter((_, i) => i !== k))}>Quitar</button>}
        </div>))}
      <div className="bar"><button type="button" className="small" onClick={() => setValores((l) => [...l, valorVacio()])}>+ Otro valor (otro cheque, otra transferencia)</button></div>

      <h3>Retenciones que le hizo el cliente</h3>
      {rets.map((r, k) => (
        <div className="campos fila-form" key={k}>
          <label className="campo">Impuesto<select value={r.tipo} onChange={(e) => setR(k, { tipo: e.target.value })}>{Object.entries(RETENCIONES).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
          {r.tipo === 'iibb' && <label className="campo">Provincia<input value={r.jurisdiccion} onChange={(e) => setR(k, { jurisdiccion: e.target.value.toUpperCase() })} /></label>}
          <label className="campo">Nº de certificado<input value={r.certificado} onChange={(e) => setR(k, { certificado: e.target.value })} /></label>
          <label className="campo">Importe<input inputMode="decimal" required value={r.importe} onChange={(e) => setR(k, { importe: e.target.value })} placeholder="0,00" /></label>
          <button type="button" className="link small" onClick={() => setRets((l) => l.filter((_, i) => i !== k))}>Quitar</button>
        </div>))}
      <div className="bar"><button type="button" className="small" onClick={() => setRets((l) => [...l, retVacia()])}>+ Agregar una retención</button></div>

      <h3>A qué facturas va</h3>
      {!pendientes.length ? <p className="muted small">No hay facturas pendientes: todo queda a cuenta.</p> : (
        <div className="tw"><table className="compacta">
          <thead><tr><th>Factura</th><th>Vence</th><th className="n">Saldo</th><th className="n">Se imputa</th></tr></thead>
          <tbody>{pendientes.map((f) => (
            <tr key={f.id}><td className="nw">{CBTE[f.tipo_cbte]} {nroCbte(f.punto_venta, f.numero)}</td><td className="nw">{fd(f.vencimiento_pago)}</td><td className="n">{pesos(f.saldo)}</td>
              <td className="n"><input inputMode="decimal" style={{ width: 130, textAlign: 'right' }} value={imput[f.id] ?? ''} aria-label={`Importe que se imputa a la factura ${nroCbte(f.punto_venta, f.numero)}`}
                onChange={(e) => { setTocado(true); setImput({ ...imput, [f.id]: e.target.value }) }} /></td></tr>))}
          </tbody></table></div>)}
      <p className="resumen-cobro">Total del recibo: <b>{pesos(total)}</b> · imputado: <b>{pesos(imputado)}</b>{total - imputado > 0.005 && <> · queda a cuenta: <b>{pesos(total - imputado)}</b></>}
        {imputado > total + 0.005 && <span className="pill bad"> se imputa más de lo cobrado</span>}</p>
      <label className="campo">Notas (salen en el recibo)<input value={notas} onChange={(e) => setNotas(e.target.value)} /></label>
      <div className="bar"><button className="pri" disabled={enviando}>{enviando ? 'Guardando…' : 'Registrar y ver el recibo'}</button><button type="button" onClick={() => listo()}>Cancelar</button></div>
      <p className="small muted">El recibo sale numerado y no se puede cambiar: si hay un error, se anula y se hace otro.</p>
    </form>
  )
}
