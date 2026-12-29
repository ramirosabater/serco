import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { supabase, mensajeError } from '../lib/supabase'
import { fd, fnum, num, umL } from '../lib/formato'
import type { Instrucciones, UM } from '../lib/tipos'
import { instruccionesPorDefecto } from '../lib/instrucciones'

// Impresión sobre el formulario azul preimpreso de la Provincia: el manifiesto de retiro y también el viaje
// a disposición final (Manifiesto Nación), que va en el mismo formulario con el número que sigue del talonario.
// En el viaje: el generador es la planta de Serco desde donde sale, el destino es el operador y los residuos
// se suman por corriente.
// Posiciones en milímetros, medidas sobre el formulario original escaneado (Manifiesto_Serco_Escaneado.pdf).
// Lo preimpreso (número, transportista Serco Ambiental, títulos) NO se imprime.

interface Datos {
  id: number; numero: string; fecha: string; tipo: 'azul' | 'rosa'; anulado: boolean; direccion_retiro: string | null; instrucciones: Instrucciones | null
  /** Corrientes elegidas al emitir (paso 1) */
  residuos_previstos?: { corriente_id: number; um: UM }[] | null
  generadores: { nombre: string; cuit: string | null; ciudad: string | null; hab_mun_nro: string | null; hab_mun_vto: string | null } | null
  generadores_principales: { nombre: string; cuit: string | null; hab_pro_nro: string | null; hab_pro_vto: string | null } | null
  transportistas: { nombre: string; hab_pro_vto: string | null } | null
  camiones: { patente: string; tipo: string | null; carga_pel_nro: string | null; carga_pel_vto: string | null } | null
  choferes: { nombre: string; carnet_nro: string | null; carga_pel_vto: string | null } | null
  manifiesto_items: { id: number; contenedor: string | null; cant_estimada: number | null; cantidad: number; um: UM
    corrientes: { codigo: string; descripcion: string | null; estado_fisico: string | null } | null }[]
}

/** Localidades de la zona: si la dirección de retiro termina con una de estas (o con la ciudad del cliente), no se imprime */
const LOCALIDADES = ['COMODORO RIVADAVIA', 'RADA TILLY', 'CALETA OLIVIA', 'PICO TRUNCADO', 'LAS HERAS', 'SARMIENTO', 'CAÑADON SECO', 'KOLUEL KAYKE',
  'PUERTO DESEADO', 'TRELEW', 'RAWSON', 'PUERTO MADRYN', 'ESQUEL', 'RIO GALLEGOS', 'RIO MAYO', 'ALTO RIO SENGUER', 'JOSE DE SAN MARTIN', 'GOBERNADOR COSTA',
  'DIADEMA ARGENTINA', 'FITZ ROY', 'JARAMILLO', 'TRES CERROS', 'PERITO MORENO', 'LOS ANTIGUOS', 'CHUBUT', 'SANTA CRUZ']
const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.\s]+/g, ' ').trim().toUpperCase()
/** Sitio de recolección para imprimir: la dirección sin la ciudad del final ("RUTA 26 KM 2 - COMODORO RIVADAVIA" → "RUTA 26 KM 2") */
function sitio(dir: string | null | undefined, ciudades: string[]) {
  let d = (dir ?? '').trim()
  const set = new Set(ciudades.map(norm).filter(Boolean))
  for (let i = 0; i < 2; i++) {
    const m = d.match(/^(.*\S)\s*[-–·,/]\s*([^-–·,/]+)$/)
    if (!m || !set.has(norm(m[2]))) break
    d = m[1].trim()
  }
  return set.has(norm(d)) ? '' : d
}
const SELECT = `id, numero, fecha, tipo, anulado, direccion_retiro, instrucciones, residuos_previstos,
  generadores(nombre, cuit, ciudad, hab_mun_nro, hab_mun_vto),
  generadores_principales(nombre, cuit, hab_pro_nro, hab_pro_vto),
  transportistas(nombre, hab_pro_vto),
  camiones(patente, tipo, carga_pel_nro, carga_pel_vto),
  choferes(nombre, carnet_nro, carga_pel_vto),
  manifiesto_items(id, contenedor, cant_estimada, cantidad, um, corrientes(codigo, descripcion, estado_fisico))`

const SELECT_VIAJE = `id, numero, fecha,
  generadores_principales(nombre, cuit, direccion, ciudad, hab_mun_nro, hab_mun_vto),
  operadores(nombre, cuit, hab_pro_nro, hab_pro_vto),
  transportistas(nombre, hab_pro_vto),
  camiones(patente, tipo, carga_pel_nro, carga_pel_vto),
  choferes(nombre, carnet_nro, carga_pel_vto),
  manifiesto_items(id, contenedor, cantidad, um, corrientes(codigo, descripcion, estado_fisico), manifiestos(viaje_id))`

interface Viaje {
  id: number; numero: string; fecha: string
  generadores_principales: { nombre: string; cuit: string | null; direccion: string | null; ciudad: string | null; hab_mun_nro: string | null; hab_mun_vto: string | null } | null
  operadores: { nombre: string; cuit: string | null; hab_pro_nro: string | null; hab_pro_vto: string | null } | null
  transportistas: Datos['transportistas']; camiones: Datos['camiones']; choferes: Datos['choferes']
  manifiesto_items: { id: number; contenedor: string | null; cantidad: number; um: UM; corrientes: { codigo: string; descripcion: string | null; estado_fisico: string | null } | null; manifiestos: { viaje_id: number | null } | null }[]
}

/** El viaje, puesto en la forma de un manifiesto para el mismo formulario: residuos sumados por corriente y unidad */
function viajeComoManifiesto(v: Viaje): Datos {
  const grupos = new Map<string, Datos['manifiesto_items'][number] & { contenedores: Set<string> }>()
  for (const i of v.manifiesto_items) {
    if (i.manifiestos?.viaje_id === v.id) continue   // el renglón del formulario del viaje del Access: ya está sumado
    const k = `${i.corrientes?.codigo}|${i.um}`
    const g = grupos.get(k) ?? { id: i.id, contenedor: null, cant_estimada: null, cantidad: 0, um: i.um, corrientes: i.corrientes, contenedores: new Set<string>() }
    g.cantidad += Number(i.cantidad); if (i.contenedor) g.contenedores.add(i.contenedor)
    grupos.set(k, g)
  }
  const items = [...grupos.values()].map(({ contenedores, ...g }) => ({ ...g, contenedor: contenedores.size === 1 ? [...contenedores][0] : contenedores.size ? 'VARIOS' : null }))
  const gp = v.generadores_principales, op = v.operadores
  return {
    id: v.id, numero: v.numero, fecha: v.fecha, tipo: 'azul', anulado: false, instrucciones: null,
    direccion_retiro: gp?.direccion ?? null,
    generadores: gp ? { nombre: gp.nombre, cuit: gp.cuit, ciudad: gp.ciudad, hab_mun_nro: gp.hab_mun_nro, hab_mun_vto: gp.hab_mun_vto } : null,
    generadores_principales: op ? { nombre: op.nombre, cuit: op.cuit, hab_pro_nro: op.hab_pro_nro, hab_pro_vto: op.hab_pro_vto } : null,
    transportistas: v.transportistas, camiones: v.camiones, choferes: v.choferes, manifiesto_items: items,
  }
}

const RENGLONES = 7

/** Dónde va cada dato del formulario (mm desde el borde superior izquierdo de la hoja).
    Es el formulario con VEHÍCULO / ACOPLADO y CANT. ESTIMADA / CANT. REAL (hoja de 21,5 × 30 cm). */
type P = [number, number, number]   // x, y, ancho
interface Modelo {
  nombre: string; guia: string | null
  gen: P[]; transpVto: P; op: P[]; ajusteNombre: number   // nombre, CUIT, RPGyOSP, vigencia
  veh: P[]; chofer: P[]; ajusteChofer: number              // tipo, dominio, Nº reg., vigencia · nombre, licencia, vigencia
  filaY: number; paso: number                                  // sección 3: centro del primer renglón y distancia entre renglones
  contenedor: P; estimada: P | null; cantidad: P; desc: [number, number]; um: P; fisico: P; corriente: P
  instr: [number, number, number[]]                            // x, ancho, y de inhalación / dérmica / oral
  peligros: [number, number][]; si: number; no: number; instructivos: number[]
  certGen: P; certTitulo: P; certTransp: P
  recFecha: P; recSitio: P; entrega: P; ajusteSitio: number
}
const MODELOS: Record<'anterior', Modelo> = {
  anterior: {
    nombre: 'Modelo anterior (con VEHÍCULO y ACOPLADO)', guia: '/formulario-azul.jpg',
    gen: [[85.5, 60.6, 25.5], [112, 60.9, 26], [139.5, 60.9, 26], [167, 60.9, 26]], transpVto: [167, 65.4, 26],
    op: [[85.5, 69.7, 25.5], [112, 70, 26], [139.5, 70, 26], [167, 70, 26]], ajusteNombre: 20,
    veh: [[67, 87.6, 45], [114, 87.6, 22], [138.5, 87.6, 26], [167, 87.6, 26]], chofer: [[41, 98.2, 53], [115, 100.2, 26], [160, 98.2, 32]], ajusteChofer: 999,
    filaY: 117.8, paso: 4.2,
    contenedor: [18, 0, 15.5], estimada: [36, 0, 25], cantidad: [64.5, 0, 19.5], desc: [85.5, 26], um: [112.5, 0, 22], fisico: [136, 0, 26], corriente: [163.5, 0, 29],
    instr: [67, 40, [158, 162.5, 166.8]],
    peligros: [[136.6, 157.2], [168.5, 156.9], [128.4, 161.5], [182.3, 161.3]], si: 148.5, no: 176.5, instructivos: [178.7, 186.5, 194.3, 202.2, 210.1],
    certGen: [152, 228.8, 40], certTitulo: [110, 236.4, 38], certTransp: [152, 236.4, 40],
    recFecha: [19, 268.8, 64], recSitio: [19, 272.8, 66], entrega: [87, 273, 60], ajusteSitio: 44,
  },
}
const cuitF = (c?: string | null) => (c && /^\d{11}$/.test(c) ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : c ?? '')

/** Corta un texto en renglones de hasta n caracteres, sin partir palabras */
function cortar(s: string, n: number): string[] {
  const out: string[] = []; let linea = ''
  for (const p of s.split(/\s+/).filter(Boolean)) {
    if ((linea + ' ' + p).trim().length > n && linea) { out.push(linea); linea = p } else linea = (linea + ' ' + p).trim()
  }
  if (linea) out.push(linea)
  return out.length ? out : ['']
}

/** Un dato en el formulario: x e y (centro del renglón) en mm, ancho en mm */
function F({ x, y, w, t, c }: { x: number; y: number; w: number; t?: ReactNode; c?: 'sm' | 'xs' | 'x' | 'dos' }) {
  if (t == null || t === '') return null
  const dos = c === 'dos'   // texto largo: letra más chica, hasta dos renglones dentro de la misma celda
  return <div className={`fd ${c ?? ''}`} style={{ left: `${x}mm`, top: `${y - (dos ? 2.2 : 1.8)}mm`, width: `${w}mm` }}>{t}</div>
}
/** Descripción de la corriente para el formulario: en minúscula, con los códigos (Y9, Y48) en mayúscula */
function descMinuscula(s: string | null | undefined): string {
  return (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/\by\d+[a-z]?\b/g, (x) => x.toUpperCase())
}

/** Reparte los 7 renglones de la sección 3 entre los residuos: parejo, y lo que sobra a las descripciones más largas */
function repartirRenglones(textos: string[], total = RENGLONES): number[] {
  const n = Math.min(textos.length, total)
  if (!n) return []
  const base = Math.floor(total / n)
  const out = textos.slice(0, n).map(() => base)
  const orden = textos.slice(0, n).map((t, i) => [t.length, i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (let k = 0; k < total - base * n; k++) out[orden[k][1]]++
  return out
}

/** La letra más grande con la que la descripción entra en su espacio (26 mm de ancho y los renglones que le tocan) */
function letraDescripcion(texto: string, renglones: number, ancho = 26, paso = 4.2): { size: number; alto: number; entra: boolean } {
  const alto = renglones * paso - 0.6
  const tamanos = [2.5, 2.2, 1.95, 1.75, 1.55, 1.4]
  for (const size of tamanos) {
    const porLinea = Math.floor(ancho / (size * 0.53))
    if (cortar(texto, porLinea).length * size * 1.15 <= alto) return { size, alto, entra: true }
  }
  return { size: tamanos[tamanos.length - 1], alto, entra: false }
}

/** Ajusta la letra al largo del texto para que entre en la celda */
const ajuste = (t: string | null | undefined, max: number) => (t && t.length > max ? 'dos' : 'xs') as 'dos' | 'xs'

interface Calib { x: number; y: number }
const leerCalib = (): Calib => { try { return JSON.parse(localStorage.getItem('sgrp-calib-azul') ?? '') } catch { return { x: 0, y: 0 } } }

export default function ImprimirManifiesto({ viaje = false }: { viaje?: boolean }) {
  const { id } = useParams()
  const [m, setM] = useState<Datos | null>(null)
  const [ciudades, setCiudades] = useState<string[]>(LOCALIDADES)
  // Corrientes de lo previsto al emitir (descripción y estado físico para la sección 3)
  const [corrPrev, setCorrPrev] = useState<Record<number, { codigo: string; descripcion: string | null; estado_fisico: string | null }>>({})
  const [p, setP] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [calib, setCalib] = useState<Calib>(leerCalib)
  const [guia, setGuia] = useState(true)
  const modelo = 'anterior' as const
  // Impresión desde PDF: el navegador no le agrega fecha, título ni link, ni márgenes propios
  const pdfRef = useRef<HTMLDivElement>(null)
  const [armando, setArmando] = useState<Window | null | false>(false)
  const [errorPdf, setErrorPdf] = useState('')
  /** Arma el PDF de la hoja (A4, a tamaño real) y lo abre listo para imprimir */
  function imprimirPdf() {
    setErrorPdf('')
    // la pestaña se abre ya (si se abre después de armar el PDF, el navegador la bloquea)
    const w = window.open('', '_blank')
    if (w) w.document.write('<p style="font:16px Arial;padding:24px">Armando el PDF del manifiesto…</p>')
    setArmando(w)
  }
  useEffect(() => {
    if (armando === false) return
    const w = armando
    let cancelado = false
    ;(async () => {
      try {
        await document.fonts.ready
        const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')])
        const nodo = pdfRef.current
        if (!nodo || cancelado) return
        const lienzo = await html2canvas(nodo, { scale: 300 / 96, backgroundColor: '#ffffff', logging: false })
        const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true })
        pdf.addImage(lienzo.toDataURL('image/png'), 'PNG', 0, 0, 210, 297, undefined, 'FAST')
        pdf.setProperties({ title: `Manifiesto ${fnum(m?.numero ?? '')}` })
        pdf.autoPrint()
        const url = URL.createObjectURL(pdf.output('blob'))
        if (w && !w.closed) w.location.href = url
        else window.open(url, '_blank') || setErrorPdf('El navegador bloqueó la pestaña del PDF: permití las ventanas emergentes de este sitio y volvé a tocar el botón.')
        setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000)
      } catch (e) {
        if (w && !w.closed) w.close()
        setErrorPdf(`No se pudo armar el PDF: ${(e as Error).message}`)
      } finally {
        if (!cancelado) setArmando(false)
      }
    })()
    return () => { cancelado = true }
  }, [armando]) // eslint-disable-line react-hooks/exhaustive-deps
  const M = MODELOS[modelo]
  const [escala, setEscala] = useState(1)
  const marco = useRef<HTMLDivElement>(null)
  const [sp] = useSearchParams()
  // Qué secciones salen: al emitir la 1, 2, 4 y 5 (más fechas); al entrar a planta, la 3 (residuos)
  const [que, setQue] = useState<'sin3' | '3' | 'todo' | ''>(sp.get('que') === '3' ? '3' : '')

  useEffect(() => {
    if (viaje) supabase.from('manifiestos_nacion').select(SELECT_VIAJE).eq('id', Number(id)).maybeSingle()
      .then(({ data, error }) => { if (error || !data) setError(error ? mensajeError(error) : 'No existe este Manifiesto Nación.'); else setM(viajeComoManifiesto(data as unknown as Viaje)) })
    else supabase.from('manifiestos').select(SELECT).eq('id', Number(id)).maybeSingle()
      .then(({ data, error }) => { if (error || !data) setError(error ? mensajeError(error) : 'No existe este manifiesto.'); else setM(data as unknown as Datos) })
    supabase.from('parametros').select('clave, valor').like('clave', 'form_%')
      .then(({ data }) => setP(Object.fromEntries((data ?? []).map((x) => [x.clave, x.valor]))))
  }, [id, viaje])

  useEffect(() => {
    const ids = (m?.residuos_previstos ?? []).map((x) => x.corriente_id)
    if (!ids.length) return
    supabase.from('corrientes').select('id, codigo, descripcion, estado_fisico').in('id', ids)
      .then(({ data }) => setCorrPrev(Object.fromEntries((data ?? []).map((c) => [c.id, c]))))
  }, [m])

  useEffect(() => { try { localStorage.setItem('sgrp-calib-azul', JSON.stringify(calib)) } catch { /* sin almacenamiento */ } }, [calib])
  // Las ciudades cargadas en los clientes y sus direcciones, para sacarlas del sitio de recolección
  useEffect(() => {
    Promise.all([supabase.from('generadores').select('ciudad').not('ciudad', 'is', null).limit(5000),
      supabase.from('generador_direcciones').select('ciudad').not('ciudad', 'is', null).limit(5000)])
      .then(([a, b]) => setCiudades([...LOCALIDADES, ...[...(a.data ?? []), ...(b.data ?? [])].map((x) => String(x.ciudad))]))
  }, [])
  useEffect(() => {
    document.body.classList.add('modo-formulario')
    // Hoja sin márgenes para todo el documento: así el navegador no imprime la fecha, el título y el link arriba y abajo
    const st = document.createElement('style')
    st.textContent = '@page { size: A4; margin: 0; }'
    document.head.appendChild(st)
    return () => { document.body.classList.remove('modo-formulario'); st.remove() }
  }, [])

  // La hoja se achica para entrar en pantalla; al imprimir sale a tamaño real
  useLayoutEffect(() => {
    const ajustar = () => { if (marco.current) setEscala(Math.min(1, (marco.current.clientWidth - 24) / (210 * 96 / 25.4))) }
    ajustar(); addEventListener('resize', ajustar); return () => removeEventListener('resize', ajustar)
  }, [m])

  if (error) return <p className="aviso bad">{error}</p>
  if (!m) return <p className="cargando">Preparando la impresión…</p>
  const volver = <p><Link to={viaje ? `/nacion/${m.id}` : `/manifiestos/${m.id}`}>{viaje ? 'Volver al Manifiesto Nación' : 'Volver al manifiesto'}</Link></p>
  if (m.tipo !== 'azul') return <>{volver}<div className="aviso haz">Este manifiesto es de otro transportista (formulario rosa): lo completa el transportista y no se imprime desde el sistema.</div></>
  if (m.anulado) return <>{volver}<div className="aviso bad">El manifiesto está anulado.</div></>

  const g = m.generadores, op = m.generadores_principales, ca = m.camiones, ch = m.choferes
  const d = fd(m.fecha)
  // Con los residuos cargados en planta se imprime lo cargado; antes, lo previsto al emitir (sin cantidades ni contenedor)
  const prev = (m.residuos_previstos ?? [])
  const hayPrev = prev.length > 0
  const items: (Omit<Datos['manifiesto_items'][number], 'cantidad'> & { cantidad: number | null })[] = m.manifiesto_items.length ? m.manifiesto_items
    : prev.map((x, k) => ({ id: -k - 1, contenedor: null, cant_estimada: null, cantidad: null, um: x.um, corrientes: corrPrev[x.corriente_id] ?? null }))
  const cargados = m.manifiesto_items.length > 0
  // Cada residuo ocupa una parte de los 7 renglones; su descripción, en minúscula, con la letra que entre
  const descs = items.map((i) => descMinuscula(i.corrientes?.descripcion))
  const reparto = repartirRenglones(descs)
  // Bloque 4: las del manifiesto; si no tiene (los del Access), las de Configuración → Parámetros
  const ins = m.instrucciones ?? instruccionesPorDefecto(p)
  const parte = que || (cargados ? 'todo' : 'sin3')
  const con3 = parte !== 'sin3', conResto = parte !== '3'
  // Sección 3: descripción, U.M., estado físico y corriente salen al emitir si se eligieron ahí (si no, con la sección 3);
  // contenedor y cantidades, solo cuando ya se cargaron en planta
  const colsCorriente = parte === 'todo' || (parte === 'sin3' ? hayPrev : !hayPrev)
  const colsMano = cargados && parte !== 'sin3'

  const filas: ReactNode[] = []
  const abreviadas: string[] = []
  let r = 0
  items.forEach((i, k) => {
    if (k >= reparto.length) return
    {
      const y = M.filaY + r * M.paso
      // Si el formulario tuviera una sola columna de cantidad, va la real (o la estimada si todavía no se pesó)
      const cant = M.estimada ? i.cantidad : i.cantidad ?? i.cant_estimada
      if (colsMano) filas.push(
        <F key={`t${k}`} x={M.contenedor[0]} y={y} w={M.contenedor[2]} t={i.contenedor ?? (i.um === 'LTS' ? 'Cisterna' : '')} c="sm" />,
        M.estimada && <F key={`e${k}`} x={M.estimada[0]} y={y} w={M.estimada[2]} t={i.cant_estimada != null ? num(i.cant_estimada) : ''} />,
        <F key={`q${k}`} x={M.cantidad[0]} y={y} w={M.cantidad[2]} t={cant != null ? num(cant) : ''} />)
      if (colsCorriente) filas.push(
        <F key={`u${k}`} x={M.um[0]} y={y} w={M.um[2]} t={umL(i.um)} />,
        <F key={`f${k}`} x={M.fisico[0]} y={y} w={M.fisico[2]} t={i.corrientes?.estado_fisico ?? ''} c="sm" />,
        <F key={`c${k}`} x={M.corriente[0]} y={y} w={M.corriente[2]} t={i.corrientes?.codigo} />)
      if (colsCorriente && descs[k]) {
        const { size, alto, entra } = letraDescripcion(descs[k], reparto[k], M.desc[1], M.paso)
        if (!entra) abreviadas.push(i.corrientes?.codigo ?? '')
        const lh = size * 1.15, lineas = Math.max(1, Math.floor(alto / lh))   // si no entra todo, termina en "…" (sin media línea cortada)
        filas.push(<div key={`d${k}`} className="fd desc" style={{ left: `${M.desc[0]}mm`, top: `${y - 1.8}mm`, width: `${M.desc[1]}mm`, maxHeight: `${lineas * lh}mm`, fontSize: `${size}mm`, lineHeight: `${lh}mm`, WebkitLineClamp: lineas }}>{descs[k]}</div>)
      }
      r += reparto[k]
    }
  })

  const datos = (
    <>
      {conResto && <>
      {/* 1. Datos identificatorios */}
      <F x={M.gen[0][0]} y={M.gen[0][1]} w={M.gen[0][2]} t={g?.nombre} c={ajuste(g?.nombre, M.ajusteNombre)} />
      <F x={M.gen[1][0]} y={M.gen[1][1]} w={M.gen[1][2]} t={cuitF(g?.cuit)} />
      <F x={M.gen[2][0]} y={M.gen[2][1]} w={M.gen[2][2]} t={g?.hab_mun_nro ?? ''} />
      <F x={M.gen[3][0]} y={M.gen[3][1]} w={M.gen[3][2]} t={g?.hab_mun_vto ? fd(g.hab_mun_vto) : ''} />
      <F x={M.transpVto[0]} y={M.transpVto[1]} w={M.transpVto[2]} t={m.transportistas?.hab_pro_vto ? fd(m.transportistas.hab_pro_vto) : ''} />
      <F x={M.op[0][0]} y={M.op[0][1]} w={M.op[0][2]} t={op?.nombre} c={ajuste(op?.nombre, M.ajusteNombre)} />
      <F x={M.op[1][0]} y={M.op[1][1]} w={M.op[1][2]} t={cuitF(op?.cuit)} />
      <F x={M.op[2][0]} y={M.op[2][1]} w={M.op[2][2]} t={op?.hab_pro_nro ?? ''} />
      <F x={M.op[3][0]} y={M.op[3][1]} w={M.op[3][2]} t={op?.hab_pro_vto ? fd(op.hab_pro_vto) : ''} />
      {/* 2. Transportista */}
      <F x={M.veh[0][0]} y={M.veh[0][1]} w={M.veh[0][2]} t={ca?.tipo ?? 'Camión'} />
      <F x={M.veh[1][0]} y={M.veh[1][1]} w={M.veh[1][2]} t={ca?.patente} />
      <F x={M.veh[2][0]} y={M.veh[2][1]} w={M.veh[2][2]} t={ca?.carga_pel_nro ?? ''} />
      <F x={M.veh[3][0]} y={M.veh[3][1]} w={M.veh[3][2]} t={ca?.carga_pel_vto ? fd(ca.carga_pel_vto) : ''} />
      <F x={M.chofer[0][0]} y={M.chofer[0][1]} w={M.chofer[0][2]} t={ch?.nombre} c={ch?.nombre && ch.nombre.length > M.ajusteChofer ? 'dos' : undefined} />
      <F x={M.chofer[1][0]} y={M.chofer[1][1]} w={M.chofer[1][2]} t={ch?.carnet_nro ?? ''} />
      <F x={M.chofer[2][0]} y={M.chofer[2][1]} w={M.chofer[2][2]} t={ch?.carga_pel_vto ? fd(ch.carga_pel_vto) : ''} />
      </>}
      {/* 3. Residuos */}
      {filas}
      {conResto && <>
      {/* 4. Instrucciones de manipulación */}
      {[ins.inhalacion, ins.dermica, ins.oral].map((t, k) => <F key={`i${k}`} x={M.instr[0]} y={M.instr[2][k]} w={M.instr[1]} t={t} />)}
      {/* Sistema de identificación de peligrosidad: inflamabilidad, reactividad, toxicidad, instrucciones especiales */}
      {M.peligros.map(([x, y], k) => ins.peligros[k] && <F key={`p${k}`} x={x} y={y} w={4} t="X" c="x" />)}
      {/* 5. Instructivos: X en SI (adjunta) o en NO */}
      {M.instructivos.map((y, k) => (
        <F key={y} x={ins.instructivos[k] ? M.si : M.no} y={y} w={4} t="X" c="x" />))}
      {/* 6. Certificaciones */}
      <F x={M.certGen[0]} y={M.certGen[1]} w={M.certGen[2]} t={d} />
      <F x={M.certTitulo[0]} y={M.certTitulo[1]} w={M.certTitulo[2]} t="Chofer" />
      <F x={M.certTransp[0]} y={M.certTransp[1]} w={M.certTransp[2]} t={d} />
      {/* 7. Declaración jurada: fecha y sitio de recolección (la dirección sin la ciudad, pedido de Serco 28/12/2026) y entrega al operador */}
      <F x={M.recFecha[0]} y={M.recFecha[1]} w={M.recFecha[2]} t={d} />
      <F x={M.recSitio[0]} y={M.recSitio[1]} w={M.recSitio[2]} t={sitio(m.direccion_retiro, [...ciudades, g?.ciudad ?? ''])} c={ajuste(sitio(m.direccion_retiro, [...ciudades, g?.ciudad ?? '']), M.ajusteSitio)} />
      <F x={M.entrega[0]} y={M.entrega[1]} w={M.entrega[2]} t={d} />
      </>}
    </>
  )

  const hoja: CSSProperties = { transform: `scale(${escala})`, transformOrigin: 'top left' }
  const avisos = [
    con3 && !items.length && 'Todavía no se cargaron los residuos (sección 3): esa parte sale en blanco.',
    parte === 'sin3' && !hayPrev && !cargados && 'Al emitir no se eligió la corriente: la sección 3 sale en blanco.',
    con3 && items.length > RENGLONES && `El ${viaje ? 'viaje' : 'manifiesto'} tiene ${items.length} ${viaje ? 'corrientes' : 'residuos'} y el formulario tiene ${RENGLONES} renglones: se imprimen los primeros ${RENGLONES}. El resto va en un segundo formulario.`,
    abreviadas.length > 0 && `Con ${items.length} corrientes no entra toda la descripción de ${abreviadas.join(', ')}: sale abreviada (termina en "…").`,
    !g && viaje && 'El viaje no tiene planta de salida cargada: el renglón del generador sale en blanco.',
    !op && viaje && 'El viaje no tiene operador cargado.',
    g && !g?.cuit && (viaje ? 'La planta de salida no tiene CUIT cargado.' : 'El generador no tiene CUIT cargado.'),
    !ca?.carga_pel_nro && 'El camión no tiene número de registro de carga peligrosa.',
    !ch?.carnet_nro && 'El chofer no tiene número de licencia cargado.',
  ].filter(Boolean) as string[]


  return (
    <>
      {/* Copia a tamaño real, fuera de la pantalla, para armar el PDF */}
      {armando !== false && createPortal(
        <div className="hoja-pdf" ref={pdfRef}><div className="capa" style={{ transform: `translate(${calib.x}mm, ${calib.y}mm)` }}>{datos}</div></div>, document.body)}
      <div className="no-imprimir">
        {volver}
        <h1>{viaje ? 'Imprimir viaje' : 'Imprimir manifiesto'} {fnum(m.numero)}</h1>
        <p className="sub">{viaje ? 'Manifiesto Nación sobre el mismo formulario azul: generador es la planta de donde sale, destino el operador, y los residuos van sumados por corriente. A mano quedan solo las firmas.'
          : 'Sobre el formulario azul preimpreso. A mano quedan solo las firmas.'}</p>
      </div>
      <div className="impresion">
        <div className="marco no-imprimir-fondo" ref={marco}>
          <div className="hoja-escala" style={{ height: `calc(297mm * ${escala})` }}>
            <div className={`hoja ${guia ? 'con-guia' : ''}`} style={hoja}>
              {guia && M.guia && <img className="guia" src={M.guia} alt="" />}
              <div className="capa" style={{ transform: `translate(${calib.x}mm, ${calib.y}mm)` }}>{datos}</div>
            </div>
          </div>
        </div>
        {/* Copia solo para la impresora: fuera de la app, a tamaño real y sin el fondo */}
        {createPortal(<div className="hoja-print"><div className="capa" style={{ transform: `translate(${calib.x}mm, ${calib.y}mm)` }}>{datos}</div></div>, document.body)}
        <div className="card stack no-imprimir" style={{ alignSelf: 'start' }} data-ayuda="imp-panel">
          <h2 style={{ margin: 0 }}>Antes de imprimir</h2>
          <p className="small muted" style={{ margin: 0 }}>Poné el formulario en la bandeja y tocá <b>Imprimir</b>: se abre el PDF de la hoja y la impresión sale sin la fecha, el título ni el link del navegador. En la impresión, escala "Predeterminada" o "Tamaño real" (no "Ajustar").</p>

          <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 4 }} data-ayuda="imp-que">
            <legend className="small muted" style={{ marginBottom: 4 }}>Qué imprimir</legend>
            <label className="small"><input type="radio" name="que" checked={parte === 'sin3'} onChange={() => setQue('sin3')} /> Al emitir: secciones 1, 2, 4 y 5{hayPrev ? ', y en la 3 la corriente' : ''}</label>
            <label className="small"><input type="radio" name="que" checked={parte === '3'} onChange={() => setQue('3')} disabled={!cargados} /> Al entrar a planta: solo la sección 3{hayPrev ? ' (contenedor y cantidades)' : ' (residuos)'}</label>
            <label className="small"><input type="radio" name="que" checked={parte === 'todo'} onChange={() => setQue('todo')} /> Todo el formulario</label>
          </fieldset>
          {avisos.length > 0 && <div className="aviso haz small"><ul style={{ margin: 0, paddingLeft: 18 }}>{avisos.map((a) => <li key={a}>{a}</li>)}</ul></div>}
          <label className="campo" data-ayuda="imp-calib">Mover a la derecha (mm)
            <input type="number" step="0.5" value={calib.x} onChange={(e) => setCalib({ ...calib, x: Number(e.target.value) || 0 })} /></label>
          <label className="campo">Mover hacia abajo (mm)
            <input type="number" step="0.5" value={calib.y} onChange={(e) => setCalib({ ...calib, y: Number(e.target.value) || 0 })} /></label>
          <span className="ayuda small muted">Si los datos salen corridos, ajustá y volvé a probar. Queda guardado en esta PC.</span>
          {M.guia ? <label className="small" data-ayuda="imp-guia"><input type="checkbox" checked={guia} onChange={(e) => setGuia(e.target.checked)} /> Ver el formulario de fondo</label>
            : null}
          {errorPdf && <div className="aviso bad small" role="alert">{errorPdf}</div>}
          <button className="pri" onClick={imprimirPdf} disabled={armando !== false} data-ayuda="imp-imprimir">{armando !== false ? 'Armando el PDF…' : 'Imprimir'}</button>
          <span className="small muted">Se imprimen solo los datos, nunca el fondo.</span>
          <button className="link small" onClick={() => window.print()}>Imprimir directo desde el navegador (sin PDF)</button>
        </div>
      </div>
    </>
  )
}
