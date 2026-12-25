import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { avisarCambio, Aviso, cant, fd, hoyAR, km, nu, pesos, textoError, tx, useProveedores, useVehiculos } from './comun'

interface Lectura { id: number; vehiculo_id: number; fecha: string; km: number | null; litros: number | null; importe: number | null; notas: string | null
  mant_vehiculos: { dominio: string } | null; mant_proveedores: { nombre: string } | null }

// Carga rápida de km y combustible. Con los km el sistema sabe cuándo toca cada service; con los litros, el consumo.
export default function MantKm() {
  const [qs] = useSearchParams()
  const { puedeEditar } = useAuth()
  const vehiculos = useVehiculos()
  const proveedores = useProveedores()
  const vacio = { vehiculo_id: qs.get('vehiculo') ?? '', fecha: hoyAR(), km: '', litros: '', importe: '', proveedor_id: '', notas: '' }
  const [f, setF] = useState(vacio)
  const [lista, setLista] = useState<Lectura[] | null>(null)
  const [filtro, setFiltro] = useState(qs.get('vehiculo') ?? '')
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})

  const cargar = () => {
    let q = supabase.from('mant_lecturas').select('id, vehiculo_id, fecha, km, litros, importe, notas, mant_vehiculos(dominio), mant_proveedores(nombre)')
      .order('fecha', { ascending: false }).order('id', { ascending: false }).limit(100)
    if (filtro) q = q.eq('vehiculo_id', Number(filtro))
    q.then(({ data }) => { setLista((data ?? []) as unknown as Lectura[]); avisarCambio() })
  }
  useEffect(cargar, [filtro]) // eslint-disable-line react-hooks/exhaustive-deps

  const v = vehiculos.find((x) => x.id === Number(f.vehiculo_id))
  const k = nu(f.km)
  const aviso = v && k != null && k < v.km_actual ? `Es menos que el último km cargado de ${v.dominio} (${km(v.km_actual)}). Revisalo antes de guardar.`
    : v && k != null && k - v.km_actual > 5000 ? `Son ${km(k - v.km_actual)} más que la última lectura (${km(v.km_actual)}). Revisalo antes de guardar.` : null

  async function guardar(e: FormEvent) {
    e.preventDefault(); setMsg({})
    if (!f.vehiculo_id) { setMsg({ error: 'Elegí el vehículo.' }); return }
    if (nu(f.km) == null && nu(f.litros) == null) { setMsg({ error: 'Cargá los km, los litros o las dos cosas.' }); return }
    const { error } = await supabase.from('mant_lecturas').insert({
      vehiculo_id: Number(f.vehiculo_id), fecha: f.fecha, km: nu(f.km), litros: nu(f.litros), importe: nu(f.importe),
      proveedor_id: f.proveedor_id ? Number(f.proveedor_id) : null, notas: tx(f.notas),
    })
    if (error) { setMsg({ error: textoError(error.message) }); return }
    setMsg({ ok: `Guardado: ${v?.dominio}${nu(f.km) != null ? ` · ${km(nu(f.km))}` : ''}${nu(f.litros) != null ? ` · ${cant(nu(f.litros))} litros` : ''}.` })
    setF({ ...vacio, vehiculo_id: '', fecha: f.fecha, proveedor_id: f.proveedor_id }); cargar()
  }
  async function borrar(l: Lectura) {
    if (!window.confirm(`¿Borrar la carga del ${fd(l.fecha)} de ${l.mant_vehiculos?.dominio}?`)) return
    const { error } = await supabase.from('mant_lecturas').delete().eq('id', l.id)
    if (error) setMsg({ error: textoError(error.message) }); else cargar()
  }
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [key]: e.target.value })

  return (
    <>
      <h1>Km y combustible</h1>
      <p className="sub">Cargá lo que marca el odómetro y lo que se carga de combustible. Con eso avisa cuándo toca cada service.</p>
      <Aviso {...msg} />
      {puedeEditar && <form className="card stack mt" onSubmit={guardar}>
        <div className="campos">
          <label className="campo">Vehículo<select required value={f.vehiculo_id} onChange={set('vehiculo_id')}><option value="">Elegí…</option>
            {vehiculos.map((x) => <option key={x.id} value={x.id}>{x.dominio} · {km(x.km_actual)}</option>)}</select></label>
          <label className="campo">Fecha<input type="date" required value={f.fecha} onChange={set('fecha')} /></label>
          <label className="campo">Km del odómetro<input inputMode="numeric" value={f.km} onChange={set('km')} /></label>
          <label className="campo">Litros cargados<input inputMode="decimal" value={f.litros} onChange={set('litros')} /></label>
          <label className="campo">Importe ($)<input inputMode="decimal" value={f.importe} onChange={set('importe')} /></label>
          <label className="campo">Estación o proveedor<select value={f.proveedor_id} onChange={set('proveedor_id')}><option value="">—</option>
            {proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
        </div>
        <label className="campo">Notas<input value={f.notas} onChange={set('notas')} /></label>
        {aviso && <p className="aviso haz">{aviso}</p>}
        <div><button className="pri">Guardar</button></div>
      </form>}

      <section className="card mt tw">
        <div className="bar" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Últimas cargas</h2>
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Vehículo"><option value="">Todos los vehículos</option>
            {vehiculos.map((x) => <option key={x.id} value={x.id}>{x.dominio}</option>)}</select>
        </div>
        {lista === null ? <p className="cargando">Cargando…</p> : !lista.length ? <p className="muted">Todavía no hay cargas.</p> : (
          <table className="compacta">
            <thead><tr><th>Fecha</th><th>Vehículo</th><th className="n">Km</th><th className="n">Litros</th><th className="n">Importe</th><th>Estación</th><th></th></tr></thead>
            <tbody>{lista.map((l) => (
              <tr key={l.id}><td className="nw">{fd(l.fecha)}</td><td><Link to={`/mantenimiento/vehiculos/${l.vehiculo_id}`}>{l.mant_vehiculos?.dominio}</Link></td>
                <td className="n">{l.km != null ? km(l.km) : '—'}</td><td className="n">{l.litros != null ? cant(l.litros) : '—'}</td><td className="n">{pesos(l.importe)}</td>
                <td>{l.mant_proveedores?.nombre ?? <span className="muted">{l.notas ?? ''}</span>}</td>
                <td className="n">{puedeEditar && <button className="link small" onClick={() => borrar(l)}>Borrar</button>}</td></tr>))}
            </tbody>
          </table>)}
      </section>
    </>
  )
}
