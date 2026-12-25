import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { invocar, supabase, mensajeError } from '../lib/supabase'
import { fd } from '../lib/formato'
import { MenuPortal, useVista, VerComo } from './Portal'
import { CBTE, nroCbte, pesos } from './adm/comun'
import { nroRecibo } from './adm/AdmCobranzas'
import { EST_FACT } from './adm/AdmCuentaCliente'

// Portal del cliente: pedir un retiro y ver su cuenta (facturas, recibos y saldo).

interface Gen { id: number; nombre: string; direccion: string | null; telefono: string | null; celular: string | null; contacto_nombre: string | null; contacto_apellido: string | null }
interface Corriente { id: number; codigo: string; descripcion: string | null; um: string | null }
interface Pedido { id: number; generador_id: number; direccion: string | null; fecha: string | null; fecha_deseada: string | null; franja: string; estado: string; origen: string
  observaciones: string | null; previstos: { corriente_id: number; um: string; cantidad?: number | null }[]; creado: string; motivo: string | null; manifiesto_id: number | null }

export const FRANJAS: Record<string, string> = { todo_el_dia: 'Cualquier horario', manana: 'Mañana', tarde: 'Tarde' }
export const EST_RETIRO: Record<string, [string, string]> = {
  pedido: ['haz', 'Pedido: falta la fecha'], programado: ['ok', 'Programado'], hecho: ['', 'Con manifiesto'], cancelado: ['', 'Cancelado'], no_realizado: ['bad', 'No se hizo'],
}
const UMS: Record<string, string> = { KGS: 'kg', LTS: 'litros', MS3: 'm³', UNI: 'unidades' }

export function PortalPedirRetiro() {
  const { interno, g } = useVista()
  const [gens, setGens] = useState<Gen[]>([])
  const [gen, setGen] = useState<number | null>(null)
  const [dirs, setDirs] = useState<string[]>([])
  const [corrientes, setCorrientes] = useState<Corriente[]>([])
  const [pedidos, setPedidos] = useState<Pedido[]>([])
  const [f, setF] = useState({ direccion: '', fecha_deseada: '', franja: 'todo_el_dia', contenedores: '', contacto: '', telefono: '', observaciones: '' })
  const [items, setItems] = useState<{ corriente_id: string; cantidad: string; um: string }[]>([{ corriente_id: '', cantidad: '', um: 'KGS' }])
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({})
  const [enviando, setEnviando] = useState(false)
  const [ver, setVer] = useState(0)

  useEffect(() => {
    if (interno && !g) return
    let q = supabase.from('generadores').select('id, nombre, direccion, telefono, celular, contacto_nombre, contacto_apellido').order('nombre')
    if (g) q = q.eq('id', g)
    q.then(({ data }) => { const l = (data ?? []) as Gen[]; setGens(l); setGen((x) => x ?? l[0]?.id ?? null) })
    supabase.from('corrientes').select('id, codigo, descripcion, um').eq('activa', true).order('codigo').then(({ data }) => setCorrientes((data ?? []) as Corriente[]))
  }, [interno, g])
  useEffect(() => {
    if (!gen) return
    const x = gens.find((y) => y.id === gen)
    supabase.from('generador_direcciones').select('direccion').eq('generador_id', gen).order('direccion').then(({ data }) => {
      const l = [...new Set([...(data ?? []).map((d) => d.direccion as string), ...(x?.direccion ? [x.direccion] : [])])]
      setDirs(l); setF((v) => ({ ...v, direccion: l[0] ?? '', telefono: v.telefono || x?.celular || x?.telefono || '',
        contacto: v.contacto || [x?.contacto_nombre, x?.contacto_apellido].filter(Boolean).join(' ') }))
    })
  }, [gen, gens])
  useEffect(() => {
    if (interno && !g) return
    let q = supabase.from('retiros').select('id, generador_id, direccion, fecha, fecha_deseada, franja, estado, origen, observaciones, previstos, creado, motivo, manifiesto_id')
      .order('creado', { ascending: false }).limit(30)
    if (g) q = q.eq('generador_id', g)
    q.then(({ data }) => setPedidos((data ?? []) as Pedido[]))
  }, [interno, g, ver])

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const setItem = (k: number, c: Partial<(typeof items)[0]>) => setItems((l) => l.map((x, i) => (i === k ? { ...x, ...c } : x)))

  async function pedir(e: FormEvent) {
    e.preventDefault(); setMsg({})
    if (interno) { setMsg({ error: 'Esta es la vista de Serco: los pedidos los hace el cliente con su usuario (o la oficina desde Retiros).' }); return }
    if (!gen) return
    setEnviando(true)
    const previstos = items.filter((i) => i.corriente_id).map((i) => ({ corriente_id: Number(i.corriente_id), um: i.um, cantidad: i.cantidad ? Number(i.cantidad.replace(',', '.')) : null }))
    const { data, error } = await supabase.from('retiros').insert({
      generador_id: gen, direccion: f.direccion || null, fecha_deseada: f.fecha_deseada || null, franja: f.franja, contenedores: f.contenedores || null,
      contacto: f.contacto || null, telefono: f.telefono || null, observaciones: f.observaciones || null, previstos,
    }).select('id').single()
    if (error) { setEnviando(false); setMsg({ error: mensajeError(error) }); return }
    await invocar('retiros', { accion: 'avisar_pedido', id: data.id })   // si el aviso falla, el pedido igual queda cargado
    setEnviando(false)
    setMsg({ ok: 'Listo, recibimos el pedido. Te avisamos por mail cuando tenga fecha.' })
    setItems([{ corriente_id: '', cantidad: '', um: 'KGS' }]); setF((v) => ({ ...v, fecha_deseada: '', contenedores: '', observaciones: '' })); setVer((v) => v + 1)
  }
  async function cancelar(p: Pedido) {
    if (!window.confirm('¿Cancelar este pedido de retiro?')) return
    const { error } = await supabase.from('retiros').update({ estado: 'cancelado', motivo: 'Cancelado por el cliente' }).eq('id', p.id)
    if (error) setMsg({ error: mensajeError(error) }); else setVer((v) => v + 1)
  }
  const cod = (id: number) => corrientes.find((c) => c.id === id)?.codigo ?? ''
  const manana = new Date(Date.now() + 864e5).toISOString().slice(0, 10)

  return (
    <>
      <VerComo />
      <h1>Pedir un retiro</h1>
      <p className="sub">Contanos qué hay para retirar y cuándo te queda bien. Serco te confirma la fecha por mail.</p>
      <MenuPortal />
      {msg.error && <div className="aviso bad" role="alert">{msg.error}</div>}
      {msg.ok && <div className="aviso ok" role="status">{msg.ok}</div>}
      <div className="grid c2 mt">
        <form className="card stack" onSubmit={pedir}>
          <h2>Pedido nuevo</h2>
          {gens.length > 1 && <label className="campo">Empresa<select value={gen ?? ''} onChange={(e) => setGen(Number(e.target.value))}>{gens.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>}
          <label className="campo">Dirección de retiro
            {dirs.length > 1 ? <select value={f.direccion} onChange={set('direccion')}>{dirs.map((d) => <option key={d}>{d}</option>)}</select>
              : <input value={f.direccion} onChange={set('direccion')} />}</label>
          <div className="campos">
            <label className="campo">Fecha que te queda bien<input type="date" min={manana} value={f.fecha_deseada} onChange={set('fecha_deseada')} /></label>
            <label className="campo">Horario<select value={f.franja} onChange={set('franja')}>{Object.entries(FRANJAS).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
          </div>
          <div className="campo"><span>Qué hay para retirar</span>
            {items.map((it, k) => (
              <div className="campos fila-form" key={k}>
                <select value={it.corriente_id} onChange={(e) => setItem(k, { corriente_id: e.target.value, um: corrientes.find((c) => String(c.id) === e.target.value)?.um ?? it.um })} aria-label="Residuo">
                  <option value="">Elegí el residuo…</option>
                  {corrientes.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {(c.descripcion ?? '').slice(0, 60)}</option>)}
                </select>
                <input inputMode="decimal" placeholder="Cantidad aprox." value={it.cantidad} onChange={(e) => setItem(k, { cantidad: e.target.value })} style={{ maxWidth: 140 }} aria-label="Cantidad aproximada" />
                <select value={it.um} onChange={(e) => setItem(k, { um: e.target.value })} style={{ maxWidth: 120 }} aria-label="Unidad">{Object.entries(UMS).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
                {items.length > 1 && <button type="button" className="link small" onClick={() => setItems((l) => l.filter((_, i) => i !== k))}>Quitar</button>}
              </div>))}
            <button type="button" className="small" onClick={() => setItems((l) => [...l, { corriente_id: '', cantidad: '', um: 'KGS' }])}>+ Otro residuo</button>
          </div>
          <label className="campo">Contenedores<input value={f.contenedores} onChange={set('contenedores')} placeholder="Por ejemplo: 4 tambores de 200 l, cambiar 1 bolsón" /></label>
          <div className="campos">
            <label className="campo">Persona de contacto<input value={f.contacto} onChange={set('contacto')} /></label>
            <label className="campo">Teléfono<input value={f.telefono} onChange={set('telefono')} /></label>
          </div>
          <label className="campo">Algo más que tengamos que saber<textarea rows={2} value={f.observaciones} onChange={set('observaciones')} placeholder="Horario de ingreso, portería, acceso para el camión…" /></label>
          <div className="bar"><button className="pri" disabled={enviando}>{enviando ? 'Enviando…' : 'Pedir el retiro'}</button></div>
        </form>
        <section className="card">
          <h2>Mis pedidos</h2>
          {!pedidos.length ? <p className="muted">Todavía no hay pedidos.</p> : (
            <div className="tw"><table className="compacta"><tbody>{pedidos.map((p) => (
              <tr key={p.id}>
                <td className="nw"><span className={`pill ${EST_RETIRO[p.estado]?.[0] ?? ''}`}>{EST_RETIRO[p.estado]?.[1] ?? p.estado}</span>
                  <br /><span className="small muted">pedido el {fd(p.creado.slice(0, 10))}</span></td>
                <td>{p.fecha ? <b>{fd(p.fecha)}</b> : p.fecha_deseada ? <>Pediste el {fd(p.fecha_deseada)}</> : 'Sin fecha'}{p.fecha && p.franja !== 'todo_el_dia' && <> · {FRANJAS[p.franja].toLowerCase()}</>}
                  <br /><span className="small muted">{p.previstos.map((x) => cod(x.corriente_id)).filter(Boolean).join(', ') || p.direccion}</span>
                  {p.motivo && p.estado !== 'hecho' && <><br /><span className="small muted">{p.motivo}</span></>}</td>
                <td className="n">{p.estado === 'pedido' && !interno && <button className="link small" onClick={() => cancelar(p)}>Cancelar</button>}
                  {p.manifiesto_id && <Link to={`/manifiestos/${p.manifiesto_id}`} className="small">Ver el manifiesto</Link>}</td>
              </tr>))}</tbody></table></div>)}
        </section>
      </div>
    </>
  )
}

interface FactSaldo { id: number; generador_id: number; tipo_cbte: number; punto_venta: number; numero: number; fecha: string; vencimiento_pago: string | null; total: number; saldo: number; estado: string }
interface Recibo { id: number; generador_id: number; fecha: string; punto_venta: number; numero: number; total: number; anulado: boolean }

export function PortalCuenta() {
  const { interno, g, base } = useVista()
  const [facturas, setFacturas] = useState<FactSaldo[] | null>(null)
  const [recibos, setRecibos] = useState<Recibo[]>([])
  const [datosPago, setDatosPago] = useState('')
  const [verTodas, setVerTodas] = useState(false)

  useEffect(() => {
    if (interno && !g) return
    let q = supabase.from('adm_facturas_saldo').select('id, generador_id, tipo_cbte, punto_venta, numero, fecha, vencimiento_pago, total, saldo, estado').order('fecha', { ascending: false }).limit(300)
    if (g) q = q.eq('generador_id', g)
    q.then(({ data }) => setFacturas((data ?? []) as FactSaldo[]))
    let r = supabase.from('adm_cobros').select('id, generador_id, fecha, punto_venta, numero, total, anulado').eq('anulado', false).order('fecha', { ascending: false }).limit(100)
    if (g) r = r.eq('generador_id', g)
    r.then(({ data }) => setRecibos((data ?? []) as Recibo[]))
    supabase.from('parametros').select('valor').eq('clave', 'cob_datos_pago').maybeSingle().then(({ data }) => setDatosPago(String(data?.valor ?? '')))
  }, [interno, g])

  const l = facturas ?? []
  const saldo = l.reduce((a, f) => a + Number(f.saldo), 0)
  const vencido = l.filter((f) => f.estado === 'vencida').reduce((a, f) => a + Number(f.saldo), 0)
  const vis = verTodas ? l : l.filter((f) => f.saldo > 0.01)
  const pref = interno ? '/administracion' : base

  return (
    <>
      <VerComo />
      <h1>Mi cuenta</h1>
      <p className="sub">Facturas de Serco Ambiental, lo que está pendiente de pago y los recibos.</p>
      <MenuPortal />
      <div className="grid k3">
        <div className="card kpi"><div className="v">{pesos(saldo)}</div><div className="l">saldo pendiente</div></div>
        <div className={`card kpi ${vencido > 0.01 ? 'alerta' : ''}`}><div className="v">{pesos(vencido)}</div><div className="l">vencido</div></div>
        <div className="card kpi"><div className="v">{recibos[0] ? fd(recibos[0].fecha) : '—'}</div><div className="l">último pago registrado</div></div>
      </div>
      {datosPago && saldo > 0.01 && <section className="card mt"><h2>Datos para el pago</h2><p style={{ whiteSpace: 'pre-line', margin: 0 }}>{datosPago}</p></section>}
      <div className="bar mt" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>{verTodas ? 'Todas las facturas' : 'Facturas pendientes'}</h2>
        <label className="small"><input type="checkbox" checked={verTodas} onChange={(e) => setVerTodas(e.target.checked)} /> Ver también las pagadas</label>
      </div>
      <div className="card tw">
        {facturas === null ? <p className="cargando">Cargando…</p> : !vis.length ? <p className="vacio">{l.length ? 'No hay facturas pendientes. ¡Gracias!' : 'Todavía no hay facturas.'}</p> : (
          <table><thead><tr><th>Comprobante</th><th>Fecha</th><th>Vencimiento</th><th className="n">Total</th><th className="n">Saldo</th><th>Estado</th><th></th></tr></thead>
            <tbody>{vis.map((f) => (
              <tr key={f.id}>
                <td className="nw"><b>{CBTE[f.tipo_cbte]} {nroCbte(f.punto_venta, f.numero)}</b></td><td className="nw">{fd(f.fecha)}</td><td className="nw">{fd(f.vencimiento_pago)}</td>
                <td className="n">{pesos(f.total)}</td><td className="n">{pesos(f.saldo)}</td>
                <td><span className={`pill ${EST_FACT[f.estado]?.[0] ?? ''}`}>{f.estado === 'cobrada' ? 'Pagada' : f.estado === 'parcial' ? 'Pagada en parte' : EST_FACT[f.estado]?.[1]}</span></td>
                <td className="n"><Link to={`${pref}/facturas/${f.id}/imprimir`}>Ver o descargar</Link></td>
              </tr>))}</tbody></table>)}
      </div>
      {recibos.length > 0 && <>
        <h2 className="mt">Recibos</h2>
        <div className="card tw"><table className="compacta"><tbody>{recibos.map((r) => (
          <tr key={r.id}><td className="nw"><Link to={`${pref}/recibos/${r.id}/imprimir`}>Recibo {nroRecibo(r.punto_venta, r.numero)}</Link></td><td className="nw">{fd(r.fecha)}</td><td className="n">{pesos(r.total)}</td></tr>))}
        </tbody></table></div>
      </>}
    </>
  )
}
