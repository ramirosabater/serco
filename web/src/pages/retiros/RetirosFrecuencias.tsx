import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { mensajeError, supabase } from '../../lib/supabase'
import { BuscarCliente, type Cliente } from '../adm/comun'
import { Aviso, fd, hoyAR } from '../mant/comun'
import { cantidades, sumarDias, UMS, useCorrientes, type Retiro } from './comun'

interface Frec { id: number; generador_id: number; direccion: string | null; cada_dias: number; proxima: string; previstos: Retiro['previstos']; notas: string | null; activo: boolean; generadores: { nombre: string; cuit: string | null } | null }

// Clientes que se retiran cada tantos días: el sistema los propone en la programación cuando les toca.
export default function RetirosFrecuencias() {
  const { puedeEditar } = useAuth()
  const [lista, setLista] = useState<Frec[] | null>(null)
  const [form, setForm] = useState<Frec | 'nueva' | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [verBajas, setVerBajas] = useState(false)
  const cs = useCorrientes()
  const cargar = () => {
    let q = supabase.from('retiros_frecuencias').select('*, generadores(nombre, cuit)').order('proxima')
    if (!verBajas) q = q.eq('activo', true)
    q.then(({ data }) => setLista((data ?? []) as Frec[]))
  }
  useEffect(cargar, [verBajas]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <p className="small"><Link to="/retiros">← Programación de retiros</Link></p>
      <h1>Clientes con frecuencia fija</h1>
      <p className="sub">Cada cuántos días se retira cada cliente. Cuando le toca, aparece en la programación para confirmarlo; con cada manifiesto, la próxima fecha se corre sola.</p>
      <div className="bar">
        {puedeEditar && <button className="pri" onClick={() => setForm(form === 'nueva' ? null : 'nueva')}>Agregar un cliente</button>}
        <label className="small"><input type="checkbox" checked={verBajas} onChange={(e) => setVerBajas(e.target.checked)} /> Ver también las dadas de baja</label>
      </div>
      <Aviso ok={msg} />
      {form && <FormFrecuencia f={form === 'nueva' ? null : form} listo={(t) => { setForm(null); setMsg(t ?? null); cargar() }} />}
      <div className="card mt tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !lista.length ? <p className="muted">Todavía no hay clientes con frecuencia fija.</p> : (
          <table><thead><tr><th>Cliente</th><th>Cada</th><th>Próximo retiro</th><th>Qué se retira</th><th></th></tr></thead>
            <tbody>{lista.map((f) => (
              <tr key={f.id}>
                <td><b>{f.generadores?.nombre}</b>{!f.activo && <span className="pill"> de baja</span>}{f.direccion && <><br /><span className="small muted">{f.direccion}</span></>}</td>
                <td className="nw">{f.cada_dias} días</td>
                <td className="nw">{f.proxima < hoyAR() ? <span className="pill bad">{fd(f.proxima)} (atrasado)</span> : fd(f.proxima)}</td>
                <td className="small">{cantidades(f, cs) || '—'}{f.notas && <><br /><span className="muted">{f.notas}</span></>}</td>
                <td className="n">{puedeEditar && <button className="link small" onClick={() => setForm(f)}>Editar</button>}</td>
              </tr>))}</tbody></table>)}
      </div>
    </>
  )
}

function FormFrecuencia({ f, listo }: { f: Frec | null; listo: (t?: string) => void }) {
  const cs = useCorrientes()
  const [cliente, setCliente] = useState<Cliente | null>(f ? { id: f.generador_id, nombre: f.generadores?.nombre ?? '', cuit: f.generadores?.cuit ?? null, condicion_iva: null } : null)
  const [dirs, setDirs] = useState<string[]>([])
  const [v, setV] = useState({ direccion: f?.direccion ?? '', cada_dias: String(f?.cada_dias ?? 15), proxima: f?.proxima ?? sumarDias(hoyAR(), 15), notas: f?.notas ?? '', activo: f?.activo ?? true })
  const [items, setItems] = useState(f?.previstos?.length ? f.previstos.map((x) => ({ corriente_id: String(x.corriente_id), um: x.um })) : [{ corriente_id: '', um: 'KGS' }])
  const [error, setError] = useState<string | null>(null)
  const [ultimo, setUltimo] = useState<string | null>(null)

  useEffect(() => {
    if (!cliente) return
    supabase.from('generador_direcciones').select('direccion').eq('generador_id', cliente.id).order('direccion').then(({ data }) => setDirs((data ?? []).map((d) => d.direccion as string)))
    supabase.from('manifiestos').select('fecha').eq('generador_id', cliente.id).eq('anulado', false).is('viaje_id', null).order('fecha', { ascending: false }).limit(1)
      .then(({ data }) => setUltimo(data?.[0]?.fecha ?? null))
  }, [cliente])
  // Cliente nuevo: la próxima fecha sale del último retiro
  useEffect(() => { if (!f && ultimo) setV((x) => ({ ...x, proxima: sumarDias(ultimo, Number(x.cada_dias) || 15) })) }, [ultimo, v.cada_dias, f])

  async function guardar(e: FormEvent) {
    e.preventDefault(); setError(null)
    if (!cliente) { setError('Elegí el cliente.'); return }
    const fila = { generador_id: cliente.id, direccion: v.direccion || null, cada_dias: Number(v.cada_dias), proxima: v.proxima, notas: v.notas || null, activo: v.activo,
      previstos: items.filter((i) => i.corriente_id).map((i) => ({ corriente_id: Number(i.corriente_id), um: i.um })) }
    const { error } = f ? await supabase.from('retiros_frecuencias').update(fila).eq('id', f.id) : await supabase.from('retiros_frecuencias').insert(fila)
    if (error) setError(mensajeError(error)); else listo(f ? 'Frecuencia actualizada.' : 'Cliente agregado.')
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>{f ? `Frecuencia de ${f.generadores?.nombre}` : 'Cliente con frecuencia fija'}</h2>
      <Aviso error={error} />
      {!f && <BuscarCliente valor={cliente} cambiar={setCliente} />}
      <div className="campos">
        <label className="campo">Cada cuántos días<input type="number" min={1} max={365} required value={v.cada_dias} onChange={(e) => setV({ ...v, cada_dias: e.target.value })} /></label>
        <label className="campo">Próximo retiro<input type="date" required value={v.proxima} onChange={(e) => setV({ ...v, proxima: e.target.value })} /></label>
        <label className="campo">Dirección (si tiene más de una)<select value={v.direccion} onChange={(e) => setV({ ...v, direccion: e.target.value })}>
          <option value="">Cualquiera</option>{dirs.map((d) => <option key={d}>{d}</option>)}</select></label>
      </div>
      {ultimo && <p className="small muted" style={{ margin: 0 }}>Último retiro: {fd(ultimo)}</p>}
      <div className="campo"><span>Qué se retira habitualmente</span>
        {items.map((it, k) => (
          <div className="campos fila-form" key={k}>
            <select value={it.corriente_id} aria-label="Corriente" onChange={(e) => setItems((l) => l.map((x, i) => (i === k ? { corriente_id: e.target.value, um: cs.find((c) => String(c.id) === e.target.value)?.um ?? x.um } : x)))}>
              <option value="">Corriente…</option>{cs.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {(c.descripcion ?? '').slice(0, 50)}</option>)}</select>
            <select value={it.um} aria-label="Unidad" style={{ maxWidth: 90 }} onChange={(e) => setItems((l) => l.map((x, i) => (i === k ? { ...x, um: e.target.value } : x)))}>{Object.entries(UMS).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
          </div>))}
        <button type="button" className="small" onClick={() => setItems((l) => [...l, { corriente_id: '', um: 'KGS' }])}>+ Otra corriente</button>
      </div>
      <label className="campo">Notas<input value={v.notas} onChange={(e) => setV({ ...v, notas: e.target.value })} /></label>
      {f && <label><input type="checkbox" checked={!v.activo} onChange={(e) => setV({ ...v, activo: !e.target.checked })} /> Ya no se retira con frecuencia fija</label>}
      <div className="bar"><button className="pri">Guardar</button><button type="button" onClick={() => listo()}>Cancelar</button></div>
    </form>
  )
}
