import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { avisarCambio, Aviso, CONDICION_IVA, cuitF, EST_FACT_PROV, fd, hoyAR, MEDIOS, nu, Pill, pesos, textoError, tx, type Proveedor } from './comun'

interface Fact { id: number; tipo: string; punto_venta: number | null; numero: number | null; fecha: string; vencimiento: string | null; neto: number; iva: number; otros_impuestos: number
  total: number; pagado: number; saldo: number; estado: string; oc_id: number | null; notas: string | null }
interface Pago { id: number; fecha: string; medio: string; referencia: string | null; importe: number; notas: string | null; adm_pago_facturas: { factura_id: number; importe: number }[] }
const RUBROS = ['Taller', 'Repuestos', 'Gomería', 'Combustible', 'Lubricantes', 'Servicios', 'Insumos', 'Otro']

// Un proveedor: sus datos para pagar, sus facturas con el saldo de cada una y los pagos hechos.
export default function AdmProveedor() {
  const { id } = useParams()
  const pid = Number(id)
  const [qs, setQs] = useSearchParams()
  const { puedeEditar } = useAuth()
  const [p, setP] = useState<Proveedor | null | undefined>(undefined)
  const [facturas, setFacturas] = useState<Fact[]>([])
  const [pagos, setPagos] = useState<Pago[]>([])
  const [form, setForm] = useState<'datos' | 'factura' | 'pago' | null>(qs.get('factura_oc') ? 'factura' : null)
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})

  const cargar = () => {
    supabase.from('mant_proveedores').select('*').eq('id', pid).maybeSingle().then(({ data }) => setP(data as Proveedor | null))
    supabase.from('adm_facturas_proveedor_saldo').select('*').eq('proveedor_id', pid).order('fecha', { ascending: false }).limit(200).then(({ data }) => setFacturas((data ?? []) as Fact[]))
    supabase.from('adm_pagos').select('*, adm_pago_facturas(factura_id, importe)').eq('proveedor_id', pid).order('fecha', { ascending: false }).limit(200).then(({ data }) => setPagos((data ?? []) as Pago[]))
  }
  useEffect(cargar, [pid]) // eslint-disable-line react-hooks/exhaustive-deps
  if (p === undefined) return <p className="cargando">Cargando…</p>
  if (p === null) return <p>No existe ese proveedor. <Link to="/administracion/proveedores">Volver</Link></p>
  const saldo = facturas.reduce((s, f) => s + Number(f.saldo), 0)
  const aCuenta = pagos.reduce((s, x) => s + Number(x.importe) - x.adm_pago_facturas.reduce((a, b) => a + Number(b.importe), 0), 0)
  const listo = (t?: string) => { setForm(null); setQs({}); if (t) setMsg({ ok: t }); cargar(); avisarCambio() }
  const nf = (f: Fact) => `${f.tipo} ${f.punto_venta != null ? `${String(f.punto_venta).padStart(4, '0')}-${String(f.numero ?? '').padStart(8, '0')}` : ''}`.trim()

  return (
    <>
      <p className="small"><Link to="/administracion/proveedores">← Proveedores y pagos</Link></p>
      <h1>{p.nombre}</h1>
      <p className="sub">{[p.rubro, p.cuit && `CUIT ${cuitF(p.cuit)}`, p.condicion_iva && CONDICION_IVA[p.condicion_iva], p.telefono].filter(Boolean).join(' · ')}</p>
      <Aviso {...msg} />
      <div className="grid k4">
        <div className={`card kpi ${facturas.some((f) => f.estado === 'vencida') ? 'alerta' : ''}`}><div className="v">{pesos(saldo)}</div><div className="l">se le debe</div></div>
        <div className="card kpi"><div className="v">{pesos(aCuenta)}</div><div className="l">pagos a cuenta sin imputar</div></div>
        <div className="card kpi"><div className="v" style={{ fontSize: 20 }}>{p.cbu || p.alias_cbu ? <>{p.alias_cbu}<br /><span className="small">{p.cbu}</span></> : '—'}</div><div className="l">alias y CBU</div></div>
        <div className="card kpi"><div className="v">{p.plazo_pago_dias != null ? `${p.plazo_pago_dias} días` : '—'}</div><div className="l">plazo de pago</div></div>
      </div>
      {puedeEditar && <div className="bar mt">
        <button className="pri" onClick={() => setForm(form === 'factura' ? null : 'factura')}>Cargar factura</button>
        <button className="pri" onClick={() => setForm(form === 'pago' ? null : 'pago')}>Registrar un pago</button>
        <button onClick={() => setForm(form === 'datos' ? null : 'datos')}>Editar datos</button>
      </div>}
      {form === 'datos' && <FormProveedor p={p} listo={() => listo('Datos guardados.')} />}
      {form === 'factura' && <NuevaFactura p={p} oc={Number(qs.get('factura_oc')) || null} listo={listo} />}
      {form === 'pago' && <NuevoPago p={p} facturas={facturas.filter((f) => Number(f.saldo) > 0.01)} listo={listo} />}

      <section className="card mt tw">
        <h2>Facturas</h2>
        {!facturas.length ? <p className="muted">No tiene facturas cargadas.</p> : (
          <table className="compacta"><thead><tr><th>Factura</th><th>Fecha</th><th>Vence</th><th className="n">Total</th><th className="n">Pagado</th><th className="n">Saldo</th><th>Estado</th></tr></thead>
            <tbody>{facturas.map((f) => (
              <tr key={f.id}><td>{nf(f)}{f.oc_id && <> · <Link to={`/administracion/ordenes/${f.oc_id}`}>OC {f.oc_id}</Link></>}{f.notas && <><br /><span className="small muted">{f.notas}</span></>}</td>
                <td className="nw">{fd(f.fecha)}</td><td className="nw">{fd(f.vencimiento)}</td><td className="n">{pesos(f.total)}</td><td className="n">{pesos(f.pagado)}</td><td className="n">{pesos(f.saldo)}</td>
                <td><Pill e={f.estado} mapa={EST_FACT_PROV} /></td></tr>))}
            </tbody></table>)}
      </section>
      <section className="card mt tw">
        <h2>Pagos</h2>
        {!pagos.length ? <p className="muted">No tiene pagos registrados.</p> : (
          <table className="compacta"><thead><tr><th>Fecha</th><th>Medio</th><th>Referencia</th><th>Facturas que cancela</th><th className="n">Importe</th></tr></thead>
            <tbody>{pagos.map((x) => (
              <tr key={x.id}><td className="nw">{fd(x.fecha)}</td><td>{MEDIOS[x.medio]}</td><td>{x.referencia ?? '—'}</td>
                <td className="small">{x.adm_pago_facturas.map((a) => { const f = facturas.find((y) => y.id === a.factura_id); return `${f ? nf(f) : '#' + a.factura_id}: ${pesos(a.importe)}` }).join(' · ') || 'a cuenta'}</td>
                <td className="n">{pesos(x.importe)}</td></tr>))}
            </tbody></table>)}
      </section>
    </>
  )
}

export function FormProveedor({ p, listo }: { p: Proveedor | null; listo: (id?: number) => void }) {
  const [f, setF] = useState({ nombre: p?.nombre ?? '', rubro: p?.rubro ?? 'Repuestos', cuit: p?.cuit ?? '', condicion_iva: p?.condicion_iva ?? 'RI', telefono: p?.telefono ?? '', email: p?.email ?? '',
    cbu: p?.cbu ?? '', alias_cbu: p?.alias_cbu ?? '', plazo_pago_dias: p?.plazo_pago_dias != null ? String(p.plazo_pago_dias) : '', notas: p?.notas ?? '', activo: p?.activo ?? true })
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function guardar(e: FormEvent) {
    e.preventDefault()
    const fila = { nombre: f.nombre.trim(), rubro: tx(f.rubro), cuit: tx(f.cuit.replace(/\D/g, '')), condicion_iva: f.condicion_iva || null, telefono: tx(f.telefono), email: tx(f.email),
      cbu: tx(f.cbu.replace(/\s/g, '')), alias_cbu: tx(f.alias_cbu), plazo_pago_dias: nu(f.plazo_pago_dias), notas: tx(f.notas), activo: f.activo }
    if (p) { const { error } = await supabase.from('mant_proveedores').update(fila).eq('id', p.id); if (error) setError(textoError(error.message)); else listo() }
    else { const { data, error } = await supabase.from('mant_proveedores').insert(fila).select('id').single(); if (error) setError(textoError(error.message)); else listo(data.id) }
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>{p ? 'Datos del proveedor' : 'Nuevo proveedor'}</h2>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Razón social<input required value={f.nombre} onChange={set('nombre')} /></label>
        <label className="campo">Rubro<select value={f.rubro} onChange={set('rubro')}>{RUBROS.map((r) => <option key={r}>{r}</option>)}</select></label>
        <label className="campo">CUIT<input value={f.cuit} onChange={set('cuit')} /></label>
        <label className="campo">Condición de IVA<select value={f.condicion_iva} onChange={set('condicion_iva')}>{Object.entries(CONDICION_IVA).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="campo">Teléfono<input value={f.telefono} onChange={set('telefono')} /></label>
        <label className="campo">Mail<input type="email" value={f.email} onChange={set('email')} /></label>
        <label className="campo">CBU<input value={f.cbu} onChange={set('cbu')} /></label>
        <label className="campo">Alias<input value={f.alias_cbu} onChange={set('alias_cbu')} /></label>
        <label className="campo">Plazo de pago (días)<input inputMode="numeric" value={f.plazo_pago_dias} onChange={set('plazo_pago_dias')} /><span className="ayuda">Para calcular el vencimiento de sus facturas.</span></label>
      </div>
      <label className="campo">Notas<input value={f.notas} onChange={set('notas')} /></label>
      {p && <label><input type="checkbox" checked={!f.activo} onChange={(e) => setF({ ...f, activo: !e.target.checked })} /> Dado de baja</label>}
      <div className="bar"><button className="pri">Guardar</button><button type="button" onClick={() => listo()}>Cancelar</button></div>
    </form>
  )
}

function NuevaFactura({ p, oc, listo }: { p: Proveedor; oc: number | null; listo: (t?: string) => void }) {
  const vto = (fecha: string) => { if (p.plazo_pago_dias == null) return ''; const d = new Date(fecha + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + p.plazo_pago_dias); return d.toISOString().slice(0, 10) }
  const [f, setF] = useState({ tipo: p.condicion_iva === 'MT' ? 'C' : 'A', punto_venta: '', numero: '', fecha: hoyAR(), vencimiento: vto(hoyAR()), neto: '', iva: '', otros: '', total: '', oc_id: oc ? String(oc) : '', notas: '' })
  const [ocs, setOcs] = useState<{ id: number; fecha: string; total: number }[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { supabase.from('adm_ordenes_compra_vista').select('id, fecha, total').eq('proveedor_id', p.id).neq('estado', 'anulada').order('fecha', { ascending: false }).limit(30).then(({ data }) => setOcs(data ?? [])) }, [p.id])
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    const g = { ...f, [k]: e.target.value }
    if (k === 'neto' && f.tipo !== 'C') g.iva = e.target.value ? String(Math.round((nu(e.target.value) ?? 0) * 21) / 100) : ''
    if (['neto', 'iva', 'otros'].includes(k) || (k === 'neto')) g.total = String(Math.round(((nu(g.neto) ?? 0) + (nu(g.iva) ?? 0) + (nu(g.otros) ?? 0)) * 100) / 100)
    if (k === 'fecha') g.vencimiento = vto(e.target.value) || f.vencimiento
    setF(g)
  }
  async function guardar(e: FormEvent) {
    e.preventDefault(); setError(null)
    const total = nu(f.total)
    if (!total || total <= 0) { setError('Cargá el total de la factura.'); return }
    const { error } = await supabase.from('adm_facturas_proveedor').insert({ proveedor_id: p.id, tipo: f.tipo, punto_venta: nu(f.punto_venta), numero: nu(f.numero), fecha: f.fecha,
      vencimiento: f.vencimiento || null, neto: nu(f.neto) ?? 0, iva: nu(f.iva) ?? 0, otros_impuestos: nu(f.otros) ?? 0, total, oc_id: f.oc_id ? Number(f.oc_id) : null, notas: tx(f.notas) })
    if (error) setError(textoError(error.message)); else listo('Factura cargada.')
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>Factura de {p.nombre}</h2>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Tipo<select value={f.tipo} onChange={set('tipo')}>{['A', 'B', 'C', 'M', 'ticket', 'otro'].map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="campo">Punto de venta<input inputMode="numeric" value={f.punto_venta} onChange={set('punto_venta')} placeholder="0003" /></label>
        <label className="campo">Número<input inputMode="numeric" value={f.numero} onChange={set('numero')} placeholder="00001234" /></label>
        <label className="campo">Fecha<input type="date" required value={f.fecha} onChange={set('fecha')} /></label>
        <label className="campo">Vencimiento<input type="date" value={f.vencimiento} onChange={set('vencimiento')} /></label>
        <label className="campo">Orden de compra<select value={f.oc_id} onChange={set('oc_id')}><option value="">—</option>{ocs.map((o) => <option key={o.id} value={o.id}>Nº {o.id} · {fd(o.fecha)} · {pesos(o.total)}</option>)}</select></label>
      </div>
      <div className="campos">
        <label className="campo">Neto ($)<input inputMode="decimal" value={f.neto} onChange={set('neto')} /></label>
        <label className="campo">IVA ($)<input inputMode="decimal" value={f.iva} onChange={set('iva')} /><span className="ayuda">Se calcula al 21 %; corregilo si es otro.</span></label>
        <label className="campo">Percepciones y otros ($)<input inputMode="decimal" value={f.otros} onChange={set('otros')} /></label>
        <label className="campo">Total ($)<input inputMode="decimal" required value={f.total} onChange={set('total')} /></label>
      </div>
      <label className="campo">Notas<input value={f.notas} onChange={set('notas')} /></label>
      <div className="bar"><button className="pri">Guardar la factura</button><button type="button" onClick={() => listo()}>Cancelar</button></div>
    </form>
  )
}

function NuevoPago({ p, facturas, listo }: { p: Proveedor; facturas: Fact[]; listo: (t?: string) => void }) {
  const [f, setF] = useState({ fecha: hoyAR(), medio: 'transferencia', referencia: '', notas: '' })
  const [imp, setImp] = useState<Record<number, string>>({})
  const [aCuenta, setACuenta] = useState('')
  const [error, setError] = useState<string | null>(null)
  const total = Object.values(imp).reduce((s, v) => s + (nu(v) ?? 0), 0) + (nu(aCuenta) ?? 0)
  async function guardar(e: FormEvent) {
    e.preventDefault(); setError(null)
    if (total <= 0) { setError('Poné cuánto se paga de cada factura (o un importe a cuenta).'); return }
    const { data, error } = await supabase.from('adm_pagos').insert({ proveedor_id: p.id, fecha: f.fecha, medio: f.medio, referencia: tx(f.referencia), importe: Math.round(total * 100) / 100, notas: tx(f.notas) }).select('id').single()
    if (error) { setError(textoError(error.message)); return }
    const filas = Object.entries(imp).map(([k, v]) => ({ pago_id: data.id, factura_id: Number(k), importe: nu(v) ?? 0 })).filter((x) => x.importe > 0)
    if (filas.length) {
      const { error: e2 } = await supabase.from('adm_pago_facturas').insert(filas)
      if (e2) { await supabase.from('adm_pagos').delete().eq('id', data.id); setError(textoError(e2.message)); return }
    }
    listo(`Pago de ${pesos(total)} registrado.`)
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>Pago a {p.nombre}</h2>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Fecha<input type="date" required value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
        <label className="campo">Medio<select value={f.medio} onChange={(e) => setF({ ...f, medio: e.target.value })}>{Object.entries(MEDIOS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="campo">Nº de transferencia o cheque<input value={f.referencia} onChange={(e) => setF({ ...f, referencia: e.target.value })} /></label>
      </div>
      {facturas.length > 0 ? <table className="compacta"><thead><tr><th>Factura</th><th>Vence</th><th className="n">Saldo</th><th style={{ width: 160 }}>Se paga</th></tr></thead>
        <tbody>{facturas.map((x) => (
          <tr key={x.id}><td>{x.tipo} {x.punto_venta ?? ''}-{x.numero ?? ''} <Pill e={x.estado} mapa={EST_FACT_PROV} /></td><td className="nw">{fd(x.vencimiento)}</td><td className="n">{pesos(x.saldo)}</td>
            <td><div className="bar" style={{ margin: 0, flexWrap: 'nowrap' }}><input inputMode="decimal" value={imp[x.id] ?? ''} onChange={(e) => setImp({ ...imp, [x.id]: e.target.value })} aria-label="Importe a pagar" />
              <button type="button" className="link small" onClick={() => setImp({ ...imp, [x.id]: String(x.saldo) })}>Todo</button></div></td></tr>))}
        </tbody></table> : <p className="muted small">No tiene facturas con saldo: el pago queda a cuenta.</p>}
      <div className="campos">
        <label className="campo">A cuenta (sin factura) ($)<input inputMode="decimal" value={aCuenta} onChange={(e) => setACuenta(e.target.value)} /></label>
        <label className="campo">Notas<input value={f.notas} onChange={(e) => setF({ ...f, notas: e.target.value })} /></label>
      </div>
      <p><b>Total del pago: {pesos(total)}</b></p>
      <div className="bar"><button className="pri">Registrar el pago</button><button type="button" onClick={() => listo()}>Cancelar</button></div>
    </form>
  )
}
