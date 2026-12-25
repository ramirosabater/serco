import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { Aviso, BuscarCliente, fd, hoyAR, nu, pesos, textoError, tx, type Cliente } from './comun'

interface Precio { id: number; generador_id: number | null; concepto: string; corriente_id: number | null; um: string | null; contenedor: string | null; importe: number; vigente_desde: string
  notas: string | null; generadores: { nombre: string } | null; corrientes: { codigo: string; descripcion: string | null } | null }
const CONCEPTOS: Record<string, string> = { residuo: 'Por kg, litro o m³ de residuo', retiro: 'Por retiro (flete)', contenedor: 'Por contenedor', abono: 'Abono mensual' }
const UM: Record<string, string> = { KGS: 'por kg', LTS: 'por litro', MS3: 'por m³' }

// Lista de precios: la general y la especial de cada cliente. Para un cliente vale primero su precio especial
// y, si no tiene, el de la lista general. Un cambio de precio se carga con su fecha de vigencia (queda la historia).
export default function AdmPrecios() {
  const { puedeEditar } = useAuth()
  const [lista, setLista] = useState<Precio[] | null>(null)
  const [cliente, setCliente] = useState<Cliente | null>(null)
  const [verHistoria, setVerHistoria] = useState(false)
  const [form, setForm] = useState(false)
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})

  const cargar = () => {
    let q = supabase.from('adm_precios').select('*, generadores(nombre), corrientes(codigo, descripcion)').eq('activo', true).order('concepto').order('vigente_desde', { ascending: false })
    q = cliente ? q.or(`generador_id.eq.${cliente.id},generador_id.is.null`) : q.is('generador_id', null)
    q.then(({ data }) => setLista((data ?? []) as unknown as Precio[]))
  }
  useEffect(cargar, [cliente]) // eslint-disable-line react-hooks/exhaustive-deps

  // Sin la historia: solo el precio vigente de cada combinación (cliente, concepto, corriente, unidad, contenedor)
  const hoy = hoyAR()
  const clave = (p: Precio) => [p.generador_id, p.concepto, p.corriente_id, p.um, (p.contenedor ?? '').toLowerCase()].join('|')
  const vigentes = new Set<number>()
  const vistos = new Set<string>()
  for (const p of lista ?? []) if (p.vigente_desde <= hoy && !vistos.has(clave(p))) { vistos.add(clave(p)); vigentes.add(p.id) }
  const vis = (lista ?? []).filter((p) => verHistoria || vigentes.has(p.id) || p.vigente_desde > hoy)

  async function quitar(p: Precio) {
    if (!window.confirm('¿Quitar este precio? Deja de usarse en las liquidaciones nuevas.')) return
    const { error } = await supabase.from('adm_precios').update({ activo: false }).eq('id', p.id)
    if (error) setMsg({ error: textoError(error.message) }); else cargar()
  }
  const detalle = (p: Precio) => p.concepto === 'residuo' ? `${p.corrientes ? `${p.corrientes.codigo}` : 'Cualquier corriente'} · ${UM[p.um ?? ''] ?? ''}`
    : p.concepto === 'contenedor' ? `Contenedor: ${p.contenedor}` : CONCEPTOS[p.concepto]

  return (
    <>
      <h1>Precios</h1>
      <p className="sub">Sin IVA. Para cada cliente vale primero su precio especial y, si no tiene, el de la lista general. Un precio de corriente gana a uno de "cualquier corriente".</p>
      <div className="bar">
        {puedeEditar && <button className="pri" onClick={() => setForm(!form)}>Nuevo precio</button>}
        <label className="small"><input type="checkbox" checked={verHistoria} onChange={(e) => setVerHistoria(e.target.checked)} /> Ver también los precios anteriores</label>
      </div>
      <div className="card stack" style={{ maxWidth: 520 }}>
        <BuscarCliente valor={cliente} cambiar={setCliente} etiqueta="Ver los precios de un cliente (vacío = lista general)" />
      </div>
      <Aviso {...msg} />
      {form && <NuevoPrecio cliente={cliente} listo={(t) => { setForm(false); if (t) setMsg({ ok: t }); cargar() }} />}
      <div className="card mt tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !vis.length ? <p className="muted">Todavía no hay precios cargados{cliente ? ' para este cliente ni en la lista general' : ' en la lista general'}.</p> : (
          <table><thead><tr><th>Lista</th><th>Concepto</th><th>Detalle</th><th className="n">Precio sin IVA</th><th>Vigente desde</th><th></th></tr></thead>
            <tbody>{vis.map((p) => (
              <tr key={p.id} style={vigentes.has(p.id) || p.vigente_desde > hoy ? undefined : { opacity: 0.55 }}>
                <td>{p.generadores ? <b>{p.generadores.nombre}</b> : 'General'}</td><td>{CONCEPTOS[p.concepto]}</td>
                <td>{detalle(p)}{p.notas && <><br /><span className="small muted">{p.notas}</span></>}</td>
                <td className="n">{pesos(p.importe)}</td>
                <td className="nw">{fd(p.vigente_desde)}{p.vigente_desde > hoy ? <span className="pill haz"> desde ese día</span> : !vigentes.has(p.id) ? <span className="small muted"> (anterior)</span> : null}</td>
                <td className="n">{puedeEditar && <button className="link small" onClick={() => quitar(p)}>Quitar</button>}</td></tr>))}
            </tbody></table>)}
      </div>
    </>
  )
}

function NuevoPrecio({ cliente, listo }: { cliente: Cliente | null; listo: (t?: string) => void }) {
  const [paraCliente, setParaCliente] = useState<Cliente | null>(cliente)
  const [f, setF] = useState({ concepto: 'residuo', corriente_id: '', um: 'KGS', contenedor: '', importe: '', vigente_desde: hoyAR(), notas: '' })
  const [corrientes, setCorrientes] = useState<{ id: number; codigo: string; descripcion: string | null }[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { supabase.from('corrientes').select('id, codigo, descripcion').eq('activo', true).order('codigo').then(({ data }) => setCorrientes(data ?? [])) }, [])
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function guardar(e: FormEvent) {
    e.preventDefault(); setError(null)
    const importe = nu(f.importe)
    if (importe == null) { setError('Poné el precio.'); return }
    const { error } = await supabase.from('adm_precios').insert({
      generador_id: paraCliente?.id ?? null, concepto: f.concepto, importe, vigente_desde: f.vigente_desde, notas: tx(f.notas),
      corriente_id: f.concepto === 'residuo' && f.corriente_id ? Number(f.corriente_id) : null, um: f.concepto === 'residuo' ? f.um : null,
      contenedor: f.concepto === 'contenedor' ? f.contenedor.trim().toLowerCase() : null,
    })
    if (error) setError(textoError(error.message)); else listo(`Precio cargado${paraCliente ? ` para ${paraCliente.nombre}` : ' en la lista general'}.`)
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>Nuevo precio</h2>
      <Aviso error={error} />
      <div className="campos">
        <BuscarCliente valor={paraCliente} cambiar={setParaCliente} etiqueta="Cliente (vacío = lista general)" />
        <label className="campo">Concepto<select value={f.concepto} onChange={set('concepto')}>{Object.entries(CONCEPTOS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {f.concepto === 'residuo' && <>
          <label className="campo">Corriente<select value={f.corriente_id} onChange={set('corriente_id')}><option value="">Cualquier corriente</option>{corrientes.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {(c.descripcion ?? '').slice(0, 50).toLowerCase()}</option>)}</select></label>
          <label className="campo">Unidad<select value={f.um} onChange={set('um')}>{Object.entries(UM).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </>}
        {f.concepto === 'contenedor' && <label className="campo">Contenedor<input required value={f.contenedor} onChange={set('contenedor')} placeholder="tambor, bolsón, batea" /><span className="ayuda">Tal cual se escribe en el manifiesto (sin importar mayúsculas).</span></label>}
        <label className="campo">Precio sin IVA ($)<input required inputMode="decimal" value={f.importe} onChange={set('importe')} /></label>
        <label className="campo">Vigente desde<input type="date" required value={f.vigente_desde} onChange={set('vigente_desde')} /></label>
      </div>
      <label className="campo">Notas<input value={f.notas} onChange={set('notas')} placeholder="Según contrato…" /></label>
      {f.concepto === 'abono' && <span className="small muted">Con abono, la lista general no se usa para ese cliente: valen solo sus precios especiales y lo demás va incluido en el abono (a $ 0).</span>}
      <div className="bar"><button className="pri">Guardar el precio</button><button type="button" onClick={() => listo()}>Cancelar</button></div>
    </form>
  )
}
