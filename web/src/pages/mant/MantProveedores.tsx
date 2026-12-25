import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { Aviso, pesos, textoError, tx, type Proveedor } from './comun'

const RUBROS = ['Taller', 'Repuestos', 'Gomería', 'Combustible', 'Lubricantes', 'Electricidad', 'Otro']

// Talleres, casas de repuestos, gomerías y estaciones de servicio, con lo que se les gastó en el año.
export default function MantProveedores() {
  const { puedeEditar } = useAuth()
  const [lista, setLista] = useState<Proveedor[] | null>(null)
  const [gasto, setGasto] = useState<Record<number, number>>({})
  const [form, setForm] = useState<Proveedor | 'nuevo' | null>(null)
  const [verBajas, setVerBajas] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const cargar = () => {
    let q = supabase.from('mant_proveedores').select('*').order('nombre')
    if (!verBajas) q = q.eq('activo', true)
    q.then(({ data }) => setLista((data ?? []) as Proveedor[]))
    const desde = `${new Date().getFullYear()}-01-01`
    Promise.all([
      supabase.from('mant_ordenes').select('proveedor_id, costo_externo').not('proveedor_id', 'is', null).gte('fecha', desde),
      supabase.from('mant_compras').select('proveedor_id, cantidad, costo_unitario').not('proveedor_id', 'is', null).gte('fecha', desde),
      supabase.from('mant_lecturas').select('proveedor_id, importe').not('proveedor_id', 'is', null).gte('fecha', desde),
    ]).then(([o, c, l]) => {
      const g: Record<number, number> = {}
      const sum = (id: number, v: number) => { g[id] = (g[id] ?? 0) + (Number(v) || 0) }
      for (const x of o.data ?? []) sum(x.proveedor_id, x.costo_externo)
      for (const x of c.data ?? []) sum(x.proveedor_id, Number(x.cantidad) * Number(x.costo_unitario ?? 0))
      for (const x of l.data ?? []) sum(x.proveedor_id, x.importe)
      setGasto(g)
    })
  }
  useEffect(cargar, [verBajas]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <h1>Proveedores</h1>
      <p className="sub">Talleres, repuestos, gomerías y estaciones de servicio.</p>
      <div className="bar">
        {puedeEditar && <button className="pri" onClick={() => setForm(form === 'nuevo' ? null : 'nuevo')}>Nuevo proveedor</button>}
        <label className="small"><input type="checkbox" checked={verBajas} onChange={(e) => setVerBajas(e.target.checked)} /> Ver también los dados de baja</label>
      </div>
      <Aviso ok={msg} />
      {form && <EditarProveedor p={form === 'nuevo' ? null : form} listo={(t) => { setForm(null); setMsg(t ?? null); cargar() }} />}
      <div className="card mt tw">
        {lista === null ? <p className="cargando">Cargando…</p> : !lista.length ? <p className="muted">Todavía no hay proveedores cargados.</p> : (
          <table>
            <thead><tr><th>Nombre</th><th>Rubro</th><th>Teléfono</th><th>Mail</th><th>CUIT</th><th className="n">Gastado este año</th><th></th></tr></thead>
            <tbody>{lista.map((p) => (
              <tr key={p.id}>
                <td><b>{p.nombre}</b>{!p.activo && <span className="pill"> de baja</span>}{p.notas && <><br /><span className="small muted">{p.notas}</span></>}</td>
                <td>{p.rubro ?? '—'}</td>
                <td>{p.telefono ? <a href={`tel:${p.telefono}`}>{p.telefono}</a> : '—'}</td>
                <td>{p.email ? <a href={`mailto:${p.email}`}>{p.email}</a> : '—'}</td>
                <td className="nw">{p.cuit ?? '—'}</td>
                <td className="n">{gasto[p.id] ? pesos(gasto[p.id]) : '—'}</td>
                <td className="n">{puedeEditar && <button className="link small" onClick={() => setForm(p)}>Editar</button>}</td>
              </tr>))}
            </tbody>
          </table>)}
      </div>
    </>
  )
}

function EditarProveedor({ p, listo }: { p: Proveedor | null; listo: (t?: string) => void }) {
  const [f, setF] = useState({ nombre: p?.nombre ?? '', rubro: p?.rubro ?? 'Taller', cuit: p?.cuit ?? '', telefono: p?.telefono ?? '', email: p?.email ?? '', notas: p?.notas ?? '', activo: p?.activo ?? true })
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  async function guardar(e: FormEvent) {
    e.preventDefault()
    const fila = { nombre: f.nombre.trim(), rubro: tx(f.rubro), cuit: tx(f.cuit), telefono: tx(f.telefono), email: tx(f.email), notas: tx(f.notas), activo: f.activo }
    const { error } = p ? await supabase.from('mant_proveedores').update(fila).eq('id', p.id) : await supabase.from('mant_proveedores').insert(fila)
    if (error) setError(textoError(error.message)); else listo(p ? 'Proveedor actualizado.' : 'Proveedor agregado.')
  }
  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>{p ? `Editar ${p.nombre}` : 'Nuevo proveedor'}</h2>
      <Aviso error={error} />
      <div className="campos">
        <label className="campo">Nombre<input required value={f.nombre} onChange={set('nombre')} /></label>
        <label className="campo">Rubro<select value={f.rubro} onChange={set('rubro')}>{RUBROS.map((r) => <option key={r}>{r}</option>)}</select></label>
        <label className="campo">Teléfono<input value={f.telefono} onChange={set('telefono')} /></label>
        <label className="campo">Mail<input type="email" value={f.email} onChange={set('email')} /></label>
        <label className="campo">CUIT<input value={f.cuit} onChange={set('cuit')} /></label>
      </div>
      <label className="campo">Notas<input value={f.notas} onChange={set('notas')} placeholder="Horarios, contacto, condiciones" /></label>
      {p && <label><input type="checkbox" checked={!f.activo} onChange={(e) => setF({ ...f, activo: !e.target.checked })} /> Dado de baja</label>}
      <div className="bar"><button className="pri">Guardar</button><button type="button" onClick={() => listo()}>Cancelar</button></div>
    </form>
  )
}
