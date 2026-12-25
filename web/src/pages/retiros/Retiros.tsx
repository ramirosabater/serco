import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { invocar, mensajeError, supabase } from '../../lib/supabase'
import { BuscarCliente, type Cliente } from '../adm/comun'
import { Aviso, fd, hoyAR } from '../mant/comun'
import { EST_RETIRO, FRANJAS } from '../PortalExtra'
import { cantidades, diaSemana, ORIGEN, sumarDias, UMS, urlRecorrido, useCorrientes, useFlota, type CorrienteR, type Flota, type Retiro } from './comun'

interface Sugerido { frecuencia_id: number; generador_id: number; cliente: string; direccion: string | null; proxima: string; cada_dias: number; ultimo_retiro: string | null; previstos: Retiro['previstos'] }

// Programación de retiros: pedidos sin fecha, clientes a los que les toca por frecuencia y la agenda del día por camión.
export default function Retiros() {
  const { puedeEditar } = useAuth()
  const [sp, setSp] = useSearchParams()
  const dia = sp.get('dia') ?? hoyAR()
  const [pedidos, setPedidos] = useState<Retiro[]>([])
  const [delDia, setDelDia] = useState<Retiro[] | null>(null)
  const [semana, setSemana] = useState<Record<string, number>>({})
  const [sugeridos, setSugeridos] = useState<Sugerido[]>([])
  const [form, setForm] = useState<Partial<Retiro> | null>(null)
  const [msg, setMsg] = useState<{ error?: string | null; ok?: string | null }>({})
  const [ver, setVer] = useState(0)
  const [origen, setOrigen] = useState('')
  const flota = useFlota()
  const cs = useCorrientes()
  const lunes = sumarDias(dia, -((new Date(dia + 'T12:00:00Z').getUTCDay() + 6) % 7))

  useEffect(() => {
    supabase.from('retiros_vista').select('*').eq('estado', 'pedido').order('fecha_deseada', { nullsFirst: false }).order('creado')
      .then(({ data }) => setPedidos((data ?? []) as Retiro[]))
    supabase.from('retiros_vista').select('*').eq('fecha', dia).in('estado', ['programado', 'hecho', 'no_realizado']).order('orden', { nullsFirst: false }).order('id')
      .then(({ data }) => setDelDia((data ?? []) as Retiro[]))
    supabase.from('retiros').select('fecha').gte('fecha', lunes).lte('fecha', sumarDias(lunes, 6)).in('estado', ['programado', 'hecho'])
      .then(({ data }) => { const m: Record<string, number> = {}; for (const r of data ?? []) m[r.fecha] = (m[r.fecha] ?? 0) + 1; setSemana(m) })
    supabase.rpc('retiros_sugeridos', { p_hasta: sumarDias(hoyAR(), 7) }).then(({ data }) => setSugeridos((data ?? []) as Sugerido[]))
    supabase.from('parametros').select('valor').eq('clave', 'ret_origen_ruta').maybeSingle().then(({ data }) => setOrigen(String(data?.valor ?? '')))
  }, [dia, lunes, ver])

  const recargar = (ok?: string) => { setVer((v) => v + 1); setForm(null); if (ok) setMsg({ ok }) }
  const irA = (d: string) => setSp(d === hoyAR() ? {} : { dia: d })

  // Agrupado por camión, en el orden de la hoja de ruta
  const grupos = useMemo(() => {
    const m = new Map<string, Retiro[]>()
    for (const r of delDia ?? []) { const k = r.camion_id ? String(r.camion_id) : ''; m.set(k, [...(m.get(k) ?? []), r]) }
    return [...m.entries()].sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : 0))
  }, [delDia])

  async function mover(lista: Retiro[], k: number, d: -1 | 1) {
    const l = [...lista]; const j = k + d
    if (j < 0 || j >= l.length) return
    ;[l[k], l[j]] = [l[j], l[k]]
    for (let i = 0; i < l.length; i++) if (l[i].orden !== i + 1) await supabase.from('retiros').update({ orden: i + 1 }).eq('id', l[i].id)
    recargar()
  }
  async function cambiarEstado(r: Retiro, estado: 'cancelado' | 'no_realizado') {
    const motivo = window.prompt(estado === 'cancelado' ? `¿Por qué se cancela el retiro de ${r.cliente}?` : `¿Por qué no se hizo el retiro de ${r.cliente}?`)
    if (motivo === null) return
    const { error } = await supabase.from('retiros').update({ estado, motivo: motivo || null }).eq('id', r.id)
    if (error) setMsg({ error: mensajeError(error) }); else recargar(estado === 'cancelado' ? 'Retiro cancelado.' : 'Marcado como no realizado.')
  }
  async function confirmar(r: Retiro) {
    const { data, error } = await invocar<{ aviso: string }>('retiros', { accion: 'confirmar', id: r.id })
    if (error) setMsg({ error }); else recargar(data?.aviso)
  }
  async function programarSugerido(s: Sugerido) {
    const fecha = s.proxima < hoyAR() ? hoyAR() : s.proxima
    const { data, error } = await supabase.from('retiros').insert({ generador_id: s.generador_id, direccion: s.direccion, fecha, origen: 'frecuencia', frecuencia_id: s.frecuencia_id, previstos: s.previstos ?? [] })
      .select('id').single()
    if (error) { setMsg({ error: mensajeError(error) }); return }
    const { data: r } = await supabase.from('retiros_vista').select('*').eq('id', data.id).single()
    setVer((v) => v + 1); setForm(r as Retiro)
  }
  function compartir(lista: Retiro[], camion: string, chofer: string | null) {
    const ruta = urlRecorrido(origen, lista.map((r) => [r.direccion_ver, r.ciudad].filter(Boolean).join(', ')))
    const txt = [`*Retiros del ${diaSemana(dia)} ${fd(dia)}* · ${camion}${chofer ? ` · ${chofer}` : ''}`, '',
      ...lista.map((r, i) => [`*${i + 1}. ${r.cliente}*`, [r.direccion_ver, r.ciudad].filter(Boolean).join(', '), r.franja !== 'todo_el_dia' ? FRANJAS[r.franja] : '',
        cantidades(r, cs), r.contenedores ?? '', [r.contacto_ver, r.telefono_ver].filter(Boolean).join(' · '), r.observaciones ?? '',
        r.manifiesto_numero ? `Manifiesto ${r.manifiesto_numero}` : ''].filter(Boolean).join('\n')),
      ruta ? `\nRecorrido: ${ruta}` : ''].join('\n')
    window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`, '_blank', 'noopener')
  }

  return (
    <>
      <h1>Programación de retiros</h1>
      <p className="sub">Pedidos de los clientes, frecuencias fijas y la hoja de ruta de cada camión. Al emitir el manifiesto, el retiro queda hecho.</p>
      <Aviso {...msg} />
      <div className="bar">
        {puedeEditar && <button className="pri" onClick={() => setForm(form ? null : { fecha: dia, franja: 'todo_el_dia', previstos: [] })}>Nuevo retiro</button>}
        <Link to="/retiros/frecuencias"><button>Clientes con frecuencia fija</button></Link>
      </div>
      {form && <RetiroForm r={form} flota={flota} cs={cs} delDia={delDia ?? []} listo={recargar} />}

      <div className="grid c2 mt">
        <section className="card">
          <h2>Pedidos sin fecha {pedidos.length > 0 && <span className="badge">{pedidos.length}</span>}</h2>
          {!pedidos.length ? <p className="muted">No hay pedidos esperando fecha.</p> : (
            <div className="tw"><table className="compacta"><tbody>{pedidos.map((r) => (
              <tr key={r.id}>
                <td><b>{r.cliente}</b> <span className={`pill ${r.origen === 'portal' ? 'haz' : ''}`}>{ORIGEN[r.origen]}</span>
                  <br /><span className="small muted">{r.direccion_ver}{r.fecha_deseada ? ` · pide el ${fd(r.fecha_deseada)}` : ''}{r.franja !== 'todo_el_dia' ? ` (${FRANJAS[r.franja].toLowerCase()})` : ''}</span>
                  {(r.previstos.length > 0 || r.contenedores) && <><br /><span className="small">{[cantidades(r, cs), r.contenedores].filter(Boolean).join(' · ')}</span></>}
                  {r.observaciones && <><br /><span className="small muted">“{r.observaciones}”</span></>}</td>
                <td className="n nw">{puedeEditar && <><button className="small" onClick={() => setForm({ ...r, fecha: r.fecha_deseada ?? dia })}>Programar</button><br />
                  <button className="link small" onClick={() => cambiarEstado(r, 'cancelado')}>Cancelar</button></>}</td>
              </tr>))}</tbody></table></div>)}
        </section>
        <section className="card">
          <h2>Les toca por frecuencia (próximos 7 días)</h2>
          {!sugeridos.length ? <p className="muted">Ningún cliente con frecuencia fija tiene retiro pendiente. <Link to="/retiros/frecuencias">Cargar frecuencias</Link></p> : (
            <div className="tw"><table className="compacta"><tbody>{sugeridos.map((s) => (
              <tr key={s.frecuencia_id}>
                <td><b>{s.cliente}</b><br /><span className="small muted">cada {s.cada_dias} días · último retiro {fd(s.ultimo_retiro)}</span></td>
                <td className="nw">{s.proxima < hoyAR() ? <span className="pill bad">atrasado: {fd(s.proxima)}</span> : fd(s.proxima)}</td>
                <td className="n">{puedeEditar && <button className="small" onClick={() => programarSugerido(s)}>Programar</button>}</td>
              </tr>))}</tbody></table></div>)}
        </section>
      </div>

      <section className="card mt">
        <div className="bar" style={{ justifyContent: 'space-between', margin: 0 }}>
          <h2 style={{ margin: 0 }}>Retiros del {diaSemana(dia)} {fd(dia)}</h2>
          <div className="bar" style={{ margin: 0 }}>
            <button onClick={() => irA(sumarDias(dia, -1))} aria-label="Día anterior">←</button>
            <input type="date" value={dia} onChange={(e) => e.target.value && irA(e.target.value)} aria-label="Día" />
            <button onClick={() => irA(sumarDias(dia, 1))} aria-label="Día siguiente">→</button>
            {dia !== hoyAR() && <button onClick={() => irA(hoyAR())}>Hoy</button>}
          </div>
        </div>
        <div className="semana-retiros" role="group" aria-label="Semana">
          {Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)).map((d) => (
            <button key={d} className={d === dia ? 'sel' : ''} onClick={() => irA(d)}>
              <span>{diaSemana(d).slice(0, 3)} {d.slice(8)}/{d.slice(5, 7)}</span><b>{semana[d] ?? 0}</b></button>))}
        </div>
        {delDia === null ? <p className="cargando">Cargando…</p> : !delDia.length ? <p className="muted">No hay retiros programados para este día.</p> : grupos.map(([camion, lista]) => {
          const patente = lista[0].patente ?? 'Sin camión asignado'
          const chofer = lista.find((r) => r.chofer)?.chofer ?? null
          const ruta = urlRecorrido(origen, lista.map((r) => [r.direccion_ver, r.ciudad].filter(Boolean).join(', ')))
          return (
            <div key={camion || 'sin'} className="grupo-camion">
              <div className="bar" style={{ justifyContent: 'space-between' }}>
                <h3 style={{ margin: 0 }}>🚛 {patente}{chofer && <span className="muted"> · {chofer}</span>} <span className="small muted">· {lista.length} {lista.length === 1 ? 'retiro' : 'retiros'}</span></h3>
                {camion && <div className="bar" style={{ margin: 0 }}>
                  <Link to={`/retiros/hoja?dia=${dia}&camion=${camion}`}><button className="small">Hoja de ruta</button></Link>
                  <button className="small" onClick={() => compartir(lista, patente, chofer)}>Mandar por WhatsApp</button>
                  {ruta && <a href={ruta} target="_blank" rel="noopener noreferrer"><button className="small">Recorrido en Google Maps</button></a>}
                </div>}
              </div>
              <div className="tw"><table className="compacta">
                <tbody>{lista.map((r, k) => (
                  <tr key={r.id} className={r.estado === 'no_realizado' ? 'apagada' : ''}>
                    <td className="nw">{puedeEditar && camion && <span className="orden-btns">
                      <button className="link" onClick={() => mover(lista, k, -1)} disabled={k === 0} aria-label="Subir">▲</button>
                      <button className="link" onClick={() => mover(lista, k, 1)} disabled={k === lista.length - 1} aria-label="Bajar">▼</button></span>}<b>{k + 1}</b></td>
                    <td><b>{r.cliente}</b>{r.franja !== 'todo_el_dia' && <span className="pill"> {FRANJAS[r.franja]}</span>}
                      <br /><span className="small muted">{[r.direccion_ver, r.ciudad].filter(Boolean).join(', ')}</span>
                      {(r.previstos.length > 0 || r.contenedores) && <><br /><span className="small">{[cantidades(r, cs), r.contenedores].filter(Boolean).join(' · ')}</span></>}
                      {(r.observaciones || r.notas) && <><br /><span className="small muted">{[r.observaciones, r.notas].filter(Boolean).join(' · ')}</span></>}</td>
                    <td className="small">{r.contacto_ver}{r.telefono_ver && <><br /><a href={`tel:${r.telefono_ver}`}>{r.telefono_ver}</a></>}</td>
                    <td className="nw"><span className={`pill ${EST_RETIRO[r.estado]?.[0] ?? ''}`}>{EST_RETIRO[r.estado]?.[1]}</span>
                      {r.manifiesto_id && <><br /><Link className="small" to={`/manifiestos/${r.manifiesto_id}`}>Manifiesto {r.manifiesto_numero}</Link></>}
                      {r.estado === 'no_realizado' && r.motivo && <><br /><span className="small muted">{r.motivo}</span></>}
                      {r.avisado_cliente && <><br /><span className="small muted">avisado al cliente</span></>}</td>
                    <td className="n nw">{puedeEditar && r.estado === 'programado' && <>
                      <Link to={`/manifiestos/nuevo?retiro=${r.id}`}><button className="small pri">Emitir manifiesto</button></Link><br />
                      <button className="link small" onClick={() => setForm(r)}>Editar</button>{' · '}
                      <button className="link small" onClick={() => confirmar(r)} title={r.cliente_email ? `Mandarle la fecha a ${r.cliente_email}` : 'El cliente no tiene mail cargado'} disabled={!r.cliente_email}>Avisar al cliente</button><br />
                      <button className="link small" onClick={() => cambiarEstado(r, 'no_realizado')}>No se hizo</button>{' · '}
                      <button className="link small" onClick={() => cambiarEstado(r, 'cancelado')}>Cancelar</button></>}</td>
                  </tr>))}</tbody>
              </table></div>
            </div>)
        })}
      </section>
    </>
  )
}

/** Alta o cambio de un retiro (desde la oficina) */
function RetiroForm({ r, flota, cs, delDia, listo }: { r: Partial<Retiro>; flota: { camiones: Flota[]; choferes: Flota[] }; cs: CorrienteR[]; delDia: Retiro[]; listo: (ok?: string) => void }) {
  const [cliente, setCliente] = useState<Cliente | null>(r.generador_id ? { id: r.generador_id, nombre: r.cliente ?? '', cuit: r.cuit ?? null, condicion_iva: null } : null)
  const [dirs, setDirs] = useState<string[]>([])
  const [f, setF] = useState({
    direccion: r.direccion ?? '', fecha: r.fecha ?? '', franja: r.franja ?? 'todo_el_dia', camion_id: r.camion_id ? String(r.camion_id) : '', chofer_id: r.chofer_id ? String(r.chofer_id) : '',
    contenedores: r.contenedores ?? '', contacto: r.contacto ?? '', telefono: r.telefono ?? '', observaciones: r.observaciones ?? '', notas: r.notas ?? '',
  })
  const [items, setItems] = useState<{ corriente_id: string; cantidad: string; um: string }[]>(
    r.previstos?.length ? r.previstos.map((x) => ({ corriente_id: String(x.corriente_id), cantidad: x.cantidad ? String(x.cantidad) : '', um: x.um })) : [{ corriente_id: '', cantidad: '', um: 'KGS' }])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!cliente) { setDirs([]); return }
    supabase.from('generador_direcciones').select('direccion').eq('generador_id', cliente.id).order('direccion').then(({ data }) => {
      const l = (data ?? []).map((d) => d.direccion as string); setDirs(l)
      setF((v) => ({ ...v, direccion: v.direccion || l[0] || '' }))
    })
  }, [cliente])
  // Al elegir el camión: el chofer que ya tiene ese día
  useEffect(() => {
    if (!f.camion_id || f.chofer_id) return
    const otro = delDia.find((x) => String(x.camion_id) === f.camion_id && x.chofer_id)
    if (otro) setF((v) => ({ ...v, chofer_id: String(otro.chofer_id) }))
  }, [f.camion_id]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const setItem = (k: number, c: Partial<(typeof items)[0]>) => setItems((l) => l.map((x, i) => (i === k ? { ...x, ...c } : x)))
  const camion = flota.camiones.find((c) => String(c.id) === f.camion_id)
  const choferes = camion ? flota.choferes.filter((c) => c.transportista_id === camion.transportista_id) : flota.choferes

  async function guardar(e: FormEvent) {
    e.preventDefault(); setError(null)
    if (!cliente) { setError('Elegí el cliente.'); return }
    let orden = r.orden ?? null
    if (f.fecha && f.camion_id && (orden == null || f.fecha !== r.fecha || f.camion_id !== String(r.camion_id ?? ''))) {
      const { data } = await supabase.from('retiros').select('orden').eq('fecha', f.fecha).eq('camion_id', Number(f.camion_id)).in('estado', ['programado', 'hecho']).order('orden', { ascending: false, nullsFirst: false }).limit(1)
      orden = (data?.[0]?.orden ?? 0) + 1
    }
    const fila = {
      generador_id: cliente.id, direccion: f.direccion || null, fecha: f.fecha || null, franja: f.franja, camion_id: f.camion_id ? Number(f.camion_id) : null,
      chofer_id: f.chofer_id ? Number(f.chofer_id) : null, orden, contenedores: f.contenedores || null, contacto: f.contacto || null, telefono: f.telefono || null,
      observaciones: f.observaciones || null, notas: f.notas || null,
      previstos: items.filter((i) => i.corriente_id).map((i) => ({ corriente_id: Number(i.corriente_id), um: i.um, cantidad: i.cantidad ? Number(i.cantidad.replace(',', '.')) : null })),
    }
    const { error } = r.id ? await supabase.from('retiros').update(fila).eq('id', r.id) : await supabase.from('retiros').insert(fila)
    if (error) setError(mensajeError(error)); else listo(f.fecha ? `Retiro programado para el ${fd(f.fecha)}.` : 'Pedido guardado (sin fecha todavía).')
  }

  return (
    <form className="card stack mt" onSubmit={guardar}>
      <h2>{r.id ? `Retiro de ${r.cliente}` : 'Nuevo retiro'}</h2>
      <Aviso error={error} />
      {r.id ? <p className="small muted" style={{ margin: 0 }}>{ORIGEN[r.origen ?? 'oficina']}{r.fecha_deseada ? ` · el cliente pidió el ${fd(r.fecha_deseada)}` : ''}{r.observaciones ? ` · “${r.observaciones}”` : ''}</p>
        : <BuscarCliente valor={cliente} cambiar={setCliente} />}
      <div className="campos">
        <label className="campo">Dirección
          {dirs.length > 1 ? <select value={f.direccion} onChange={set('direccion')}>{dirs.map((d) => <option key={d}>{d}</option>)}</select> : <input value={f.direccion} onChange={set('direccion')} />}</label>
        <label className="campo">Fecha<input type="date" value={f.fecha} onChange={set('fecha')} /></label>
        <label className="campo">Horario<select value={f.franja} onChange={set('franja')}>{Object.entries(FRANJAS).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
        <label className="campo">Camión<select value={f.camion_id} onChange={(e) => setF({ ...f, camion_id: e.target.value, chofer_id: '' })}>
          <option value="">Sin asignar</option>{flota.camiones.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label className="campo">Chofer<select value={f.chofer_id} onChange={set('chofer_id')}>
          <option value="">Sin asignar</option>{choferes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
      </div>
      <div className="campo"><span>Qué se retira</span>
        {items.map((it, k) => (
          <div className="campos fila-form" key={k}>
            <select value={it.corriente_id} aria-label="Corriente" onChange={(e) => setItem(k, { corriente_id: e.target.value, um: cs.find((c) => String(c.id) === e.target.value)?.um ?? it.um })}>
              <option value="">Corriente…</option>{cs.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {(c.descripcion ?? '').slice(0, 50)}</option>)}</select>
            <input inputMode="decimal" placeholder="Cantidad aprox." value={it.cantidad} onChange={(e) => setItem(k, { cantidad: e.target.value })} style={{ maxWidth: 140 }} aria-label="Cantidad aproximada" />
            <select value={it.um} onChange={(e) => setItem(k, { um: e.target.value })} style={{ maxWidth: 90 }} aria-label="Unidad">{Object.entries(UMS).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
            {items.length > 1 && <button type="button" className="link small" onClick={() => setItems((l) => l.filter((_, i) => i !== k))}>Quitar</button>}
          </div>))}
        <button type="button" className="small" onClick={() => setItems((l) => [...l, { corriente_id: '', cantidad: '', um: 'KGS' }])}>+ Otra corriente</button>
      </div>
      <div className="campos">
        <label className="campo">Contenedores<input value={f.contenedores} onChange={set('contenedores')} placeholder="Llevar 4 tambores vacíos" /></label>
        <label className="campo">Contacto<input value={f.contacto} onChange={set('contacto')} placeholder="Si es otro que el de la ficha" /></label>
        <label className="campo">Teléfono<input value={f.telefono} onChange={set('telefono')} /></label>
      </div>
      <div className="campos">
        <label className="campo">Observaciones del cliente<input value={f.observaciones} onChange={set('observaciones')} /></label>
        <label className="campo">Notas internas (salen en la hoja de ruta)<input value={f.notas} onChange={set('notas')} /></label>
      </div>
      <div className="bar"><button className="pri">Guardar</button><button type="button" onClick={() => listo()}>Cancelar</button></div>
    </form>
  )
}
