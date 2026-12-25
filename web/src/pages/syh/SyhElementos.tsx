import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { Aviso, avisarCambio, estadoFecha, fd, hoyAR, PillVto, textoError, TIPOS_ELEMENTO, tx } from './comun'

interface Elem { id: number; tipo: string; codigo: string | null; ubicacion: string | null; camion_id: number | null; agente: string | null; capacidad: string | null
  vence: string | null; vence_ph: string | null; ultimo_control: string | null; proveedor: string | null; activo: boolean; notas: string | null; camiones?: { patente: string } | null }

// Matafuegos (carga y prueba hidráulica), kits antiderrame, botiquines y lavaojos, en planta y en cada camión.
export default function SyhElementos() {
  const { puedeEditar } = useAuth()
  const [lista, setLista] = useState<Elem[] | null>(null)
  const [form, setForm] = useState<Elem | 'nuevo' | null>(null)
  const [tipo, setTipo] = useState('')
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})
  const [ver, setVer] = useState(0)
  useEffect(() => {
    supabase.from('syh_elementos').select('*, camiones(patente)').eq('activo', true).order('tipo').order('vence', { nullsFirst: true }).then(({ data }) => setLista((data ?? []) as Elem[]))
  }, [ver])
  async function controlHoy(e: Elem) {
    const { error } = await supabase.from('syh_elementos').update({ ultimo_control: hoyAR() }).eq('id', e.id)
    if (error) setMsg({ error: textoError(error.message) }); else { setMsg({ ok: `Control de ${TIPOS_ELEMENTO[e.tipo].toLowerCase()} ${e.codigo ?? ''} registrado hoy.` }); setVer((v) => v + 1) }
  }
  const vis = (lista ?? []).filter((e) => !tipo || e.tipo === tipo)
  const peor = (e: Elem) => { const a = estadoFecha(e.vence), b = estadoFecha(e.vence_ph); return [a, b].find((x) => x.estado === 'vencido') ?? [a, b].find((x) => x.estado === 'por_vencer') ?? (e.vence ? a : b) }
  return (
    <>
      <h1>Matafuegos, kits y botiquines</h1>
      <p className="sub">Con la fecha de carga o reposición y la prueba hidráulica de cada matafuego. Avisa antes de que venzan.</p>
      <Aviso {...msg} />
      <div className="bar">
        {puedeEditar && <button className="pri" onClick={() => setForm(form ? null : 'nuevo')}>Agregar</button>}
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo"><option value="">Todos</option>{Object.entries(TIPOS_ELEMENTO).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
      </div>
      {form && <FormElemento e={form === 'nuevo' ? null : form} listo={() => { setForm(null); setVer((v) => v + 1); avisarCambio() }} />}
      <div className="card mt tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !vis.length ? <p className="muted">Todavía no hay elementos cargados.</p> : (
          <table><thead><tr><th>Qué</th><th>Dónde</th><th>Carga / reposición</th><th>Prueba hidráulica</th><th>Último control</th><th>Estado</th><th></th></tr></thead>
            <tbody>{vis.map((e) => (
              <tr key={e.id}>
                <td><b>{TIPOS_ELEMENTO[e.tipo]}{e.codigo ? ` Nº ${e.codigo}` : ''}</b>{(e.agente || e.capacidad) && <><br /><span className="small muted">{[e.agente, e.capacidad].filter(Boolean).join(' · ')}</span></>}</td>
                <td>{e.camiones ? `Camión ${e.camiones.patente}` : e.ubicacion ?? '—'}</td>
                <td className="nw">{fd(e.vence)}</td><td className="nw">{e.tipo === 'matafuego' ? fd(e.vence_ph) : ''}</td><td className="nw">{fd(e.ultimo_control)}</td>
                <td className="nw"><PillVto v={peor(e)} /></td>
                <td className="n nw">{puedeEditar && <><button className="link small" onClick={() => controlHoy(e)}>Control hecho hoy</button> · <button className="link small" onClick={() => setForm(e)}>Editar</button></>}</td>
              </tr>))}</tbody></table>)}
      </div>
    </>
  )
}

function FormElemento({ e, listo }: { e: Elem | null; listo: () => void }) {
  const [camiones, setCamiones] = useState<{ id: number; patente: string }[]>([])
  const [f, setF] = useState({ tipo: e?.tipo ?? 'matafuego', codigo: e?.codigo ?? '', donde: e?.camion_id ? 'camion' : 'planta', ubicacion: e?.ubicacion ?? '', camion_id: e?.camion_id ? String(e.camion_id) : '',
    agente: e?.agente ?? 'ABC (polvo)', capacidad: e?.capacidad ?? '', vence: e?.vence ?? '', vence_ph: e?.vence_ph ?? '', proveedor: e?.proveedor ?? '', notas: e?.notas ?? '', activo: e?.activo ?? true })
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { supabase.from('camiones').select('id, patente').eq('activo', true).order('patente').then(({ data }) => setCamiones(data ?? [])) }, [])
  const set = (k: keyof typeof f) => (x: { target: { value: string } }) => setF({ ...f, [k]: x.target.value })
  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    const fila = { tipo: f.tipo, codigo: tx(f.codigo), ubicacion: f.donde === 'planta' ? tx(f.ubicacion) : null, camion_id: f.donde === 'camion' && f.camion_id ? Number(f.camion_id) : null,
      agente: f.tipo === 'matafuego' ? tx(f.agente) : null, capacidad: tx(f.capacidad), vence: f.vence || null, vence_ph: f.tipo === 'matafuego' ? f.vence_ph || null : null,
      proveedor: tx(f.proveedor), notas: tx(f.notas), activo: f.activo }
    const { error } = e ? await supabase.from('syh_elementos').update(fila).eq('id', e.id) : await supabase.from('syh_elementos').insert(fila)
    if (error) setError(textoError(error.message)); else listo()
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>{e ? 'Editar' : 'Agregar'}</h2>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Qué es<select value={f.tipo} onChange={set('tipo')}>{Object.entries(TIPOS_ELEMENTO).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
        <label className="campo">Número o chapa<input value={f.codigo} onChange={set('codigo')} /></label>
        <label className="campo">Dónde está<select value={f.donde} onChange={set('donde')}><option value="planta">En planta u oficina</option><option value="camion">En un camión</option></select></label>
        {f.donde === 'camion' ? <label className="campo">Camión<select required value={f.camion_id} onChange={set('camion_id')}><option value="">Elegí…</option>{camiones.map((c) => <option key={c.id} value={c.id}>{c.patente}</option>)}</select></label>
          : <label className="campo">Ubicación<input value={f.ubicacion} onChange={set('ubicacion')} placeholder="Depósito, entrada, taller…" /></label>}
        {f.tipo === 'matafuego' && <label className="campo">Agente<input value={f.agente} onChange={set('agente')} list="agentes" /><datalist id="agentes"><option>ABC (polvo)</option><option>CO2</option><option>AFFF (espuma)</option><option>HCFC 123</option><option>Agua</option></datalist></label>}
        <label className="campo">Capacidad<input value={f.capacidad} onChange={set('capacidad')} placeholder="10 kg" /></label>
        <label className="campo">{f.tipo === 'matafuego' ? 'Vence la carga' : 'Vence o hay que reponer'}<input type="date" value={f.vence} onChange={set('vence')} /></label>
        {f.tipo === 'matafuego' && <label className="campo">Vence la prueba hidráulica<input type="date" value={f.vence_ph} onChange={set('vence_ph')} /></label>}
        <label className="campo">Proveedor (recarga)<input value={f.proveedor} onChange={set('proveedor')} /></label>
      </div>
      <label className="campo">Notas<input value={f.notas} onChange={set('notas')} /></label>
      {e && <label><input type="checkbox" checked={!f.activo} onChange={(x) => setF({ ...f, activo: !x.target.checked })} /> Ya no está (dado de baja)</label>}
      <div className="bar"><button className="pri">Guardar</button><button type="button" onClick={listo}>Cancelar</button></div>
    </form>
  )
}
