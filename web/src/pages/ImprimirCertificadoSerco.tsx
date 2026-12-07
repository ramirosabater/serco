import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useParams } from 'react-router-dom'
import { supabase, mensajeError } from '../lib/supabase'
import { fd, fnum, num, umL } from '../lib/formato'
import type { UM } from '../lib/tipos'

// Certificado de almacenamiento que Serco le da a cada generador, impreso SOBRE la hoja preimpresa
// ("CERTIFICADO DE ALMACENAMIENTO DE RESIDUOS PELIGROSOS Nº 734 - …", A4 apaisada, solo el original).
// Lo preimpreso (título, número, datos de Serco, firma y sello) NO se imprime: solo los datos del generador y la tabla.
// Medidas en mm desde el borde de la hoja, tomadas del modelo escaneado.

interface Manif { numero: string; fecha: string }
/** Un renglón por corriente, con cada manifiesto de transporte y su fecha */
interface Residuo { corriente: string; estado_fisico: string | null; cantidad: number; um: UM; manifiestos: Manif[]; fecha: string
  transportista: string | null; transportista_rpg: string | null }
interface Cert { numero: string; fecha: string; fecha_listado: string | null; tipo_tratamiento: string | null
  operador: { nombre: string; ubicacion: string | null }; nacion: { numero: string; fecha: string } | null; residuos: Residuo[] | null }
interface Datos {
  numero: number; rpg: number
  generador: { nombre: string; cuit: string | null; direccion: string | null; ciudad: string | null; provincia: string | null; hab_mun_nro: string | null }
  certificados: Cert[]
}

const cuitF = (c: string | null | undefined) => (c && /^\d{11}$/.test(c) ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : c ?? '')
export const numCertSerco = (rpg: number | string, n: number) => `${rpg} - ${String(n).padStart(7, '0')}`

/** Columnas de la tabla del formulario: [x, ancho] en mm */
const COL = {
  tipo: [17, 16.5], estado: [33.8, 13.8], cantidad: [47.8, 19.5],
  trpg: [67.8, 19.8], tfecha: [87.8, 16.8], tman: [104.8, 23.4],
  nman: [128.6, 18], nfecha: [146.8, 21.8], operadora: [168.8, 26.3], ubicacion: [195.4, 26.2], cdf: [221.9, 30.8], trat: [253, 27],
} as const
const Y0 = 104, PASO = 4.4, RENGLONES = 20

/** Un dato en su lugar; con texto largo achica la letra para que entre en el ancho */
function F({ x, y, w, t, alinear }: { x: number; y: number; w: number; t?: ReactNode; alinear?: 'derecha' }) {
  if (t == null || t === '') return null
  const largo = typeof t === 'string' ? t.length : 0
  const size = largo * 1.55 > w ? Math.max(1.7, (w / largo) * 1.75) : 2.7   // mm
  return <div className="fd" style={{ left: `${x}mm`, top: `${y - 1.9}mm`, width: `${w}mm`, fontSize: `${Math.min(2.7, size)}mm`, textAlign: alinear === 'derecha' ? 'right' : 'left' }}>{t}</div>
}

interface Calib { x: number; y: number }
const leerCalib = (): Calib => { try { return JSON.parse(localStorage.getItem('sgrp-calib-cert') ?? '') ?? { x: 0, y: 0 } } catch { return { x: 0, y: 0 } } }

export default function ImprimirCertificadoSerco() {
  const { numero } = useParams()
  const [d, setD] = useState<Datos | null>(null)
  const [error, setError] = useState('')
  const [calib, setCalib] = useState<Calib>(leerCalib)
  const [guia, setGuia] = useState(true)
  const [escala, setEscala] = useState(1)
  const marco = useRef<HTMLDivElement>(null)

  useEffect(() => { document.body.classList.add('modo-formulario'); return () => document.body.classList.remove('modo-formulario') }, [])
  useEffect(() => { try { localStorage.setItem('sgrp-calib-cert', JSON.stringify(calib)) } catch { /* sin almacenamiento */ } }, [calib])
  useEffect(() => {
    supabase.rpc('certificado_serco', { p_numero: Number(numero) }).then(({ data, error }) => {
      if (error || !data) setError(error ? mensajeError(error) : 'No existe ese certificado de Serco.')
      else setD(data as Datos)
    })
  }, [numero])
  // la hoja se achica para entrar en pantalla; al imprimir sale a tamaño real
  useLayoutEffect(() => {
    const ajustar = () => { if (marco.current) setEscala(Math.min(1, (marco.current.clientWidth - 24) / (297 * 96 / 25.4))) }
    ajustar(); addEventListener('resize', ajustar); return () => removeEventListener('resize', ajustar)
  }, [d])

  if (!d) return <p className={error ? 'aviso bad' : 'cargando'}>{error || 'Cargando…'}</p>
  const g = d.generador

  // tabla: por cada certificado del operador, un renglón por corriente; cada manifiesto de transporte en su renglón
  const filas: ReactNode[] = []
  let r = 0, sobran = 0
  for (const c of d.certificados) {
    for (const [k, res] of (c.residuos ?? []).entries()) {
      const mans = res.manifiestos?.length ? res.manifiestos : [{ numero: '', fecha: res.fecha }]
      mans.forEach((m, j) => {
        if (r >= RENGLONES) { sobran++; return }
        const y = Y0 + r * PASO, kk = `${c.numero}-${k}-${j}`
        filas.push(<F key={`tf${kk}`} x={COL.tfecha[0]} y={y} w={COL.tfecha[1]} t={fd(m.fecha)} />,
          <F key={`tm${kk}`} x={COL.tman[0]} y={y} w={COL.tman[1]} t={m.numero ? fnum(m.numero) : ''} />)
        if (j === 0) filas.push(
          <F key={`ti${kk}`} x={COL.tipo[0]} y={y} w={COL.tipo[1]} t={res.corriente} />,
          <F key={`es${kk}`} x={COL.estado[0]} y={y} w={COL.estado[1]} t={res.estado_fisico ?? ''} />,
          <F key={`ca${kk}`} x={COL.cantidad[0]} y={y} w={COL.cantidad[1] - 1} t={`${num(Number(res.cantidad))} ${umL(res.um)}`} alinear="derecha" />,
          <F key={`tr${kk}`} x={COL.trpg[0]} y={y} w={COL.trpg[1]} t={res.transportista_rpg ?? res.transportista ?? ''} />,
          <F key={`nm${kk}`} x={COL.nman[0]} y={y} w={COL.nman[1]} t={c.nacion ? fnum(c.nacion.numero) : ''} />,
          <F key={`nf${kk}`} x={COL.nfecha[0]} y={y} w={COL.nfecha[1]} t={c.nacion ? fd(c.nacion.fecha) : ''} />,
          <F key={`op${kk}`} x={COL.operadora[0]} y={y} w={COL.operadora[1]} t={c.operador?.nombre ?? ''} />,
          <F key={`ub${kk}`} x={COL.ubicacion[0]} y={y} w={COL.ubicacion[1]} t={c.operador?.ubicacion ?? ''} />,
          <F key={`cd${kk}`} x={COL.cdf[0]} y={y} w={COL.cdf[1]} t={c.numero} />,
          <F key={`tt${kk}`} x={COL.trat[0]} y={y} w={COL.trat[1]} t={c.tipo_tratamiento ?? ''} />)
        r++
      })
    }
  }

  const datos = (
    <>
      {/* Datos del generador */}
      <F x={48.5} y={40.9} w={95} t={g.nombre} />
      <F x={48.5} y={46.8} w={95} t={[g.direccion, g.ciudad].filter(Boolean).join(' - ')} />
      <F x={48.5} y={52.6} w={95} t={g.provincia ?? ''} />
      <F x={48.5} y={58.5} w={95} t={cuitF(g.cuit)} />
      <F x={48.5} y={65.2} w={95} t={g.hab_mun_nro ?? ''} />
      {filas}
    </>
  )

  const avisos = [
    sobran > 0 && `No entran todos los renglones: quedan ${sobran} manifiestos afuera (la hoja tiene ${RENGLONES}).`,
    !g.hab_mun_nro && 'El generador no tiene número de RPGyOSP (habilitación de generador) cargado en su ficha.',
    !g.cuit && 'El generador no tiene CUIT cargado.',
    d.certificados.some((c) => !c.nacion) && 'Algún certificado del operador no tiene Manifiesto Nación: esa columna sale en blanco.',
  ].filter(Boolean) as string[]
  const hoja: CSSProperties = { transform: `scale(${escala})`, transformOrigin: 'top left' }

  return (
    <>
      <div className="no-imprimir">
        <p><Link to="/certificados-serco?v=emitidos">Volver a los certificados de Serco</Link></p>
        <h1>Certificado {numCertSerco(d.rpg, d.numero)}</h1>
        <p className="sub">{g.nombre} · sobre la hoja preimpresa Nº {numCertSerco(d.rpg, d.numero)}. A mano queda solo la firma del generador.</p>
      </div>
      <div className="impresion">
        <div className="marco no-imprimir-fondo" ref={marco}>
          <div className="hoja-escala" style={{ height: `calc(210mm * ${escala})` }}>
            <div className={`hoja apaisada ${guia ? 'con-guia' : ''}`} style={hoja}>
              {guia && <img className="guia" src="/certificado-serco.jpg" alt="" />}
              <div className="capa" style={{ transform: `translate(${calib.x}mm, ${calib.y}mm)` }}>{datos}</div>
            </div>
          </div>
        </div>
        {/* Copia solo para la impresora: fuera de la app, a tamaño real y sin el fondo */}
        {createPortal(<div className="hoja-print apaisada"><div className="capa" style={{ transform: `translate(${calib.x}mm, ${calib.y}mm)` }}>{datos}</div></div>, document.body)}
        <div className="card stack no-imprimir" style={{ alignSelf: 'start' }}>
          <h2 style={{ margin: 0 }}>Antes de imprimir</h2>
          <p className="small muted" style={{ margin: 0 }}>Poné en la bandeja la hoja preimpresa <b>Nº {numCertSerco(d.rpg, d.numero)}</b>. Imprimí en A4 <b>horizontal</b>, a escala 100 % y sin márgenes.</p>
          {avisos.length > 0 && <div className="aviso haz small"><ul style={{ margin: 0, paddingLeft: 18 }}>{avisos.map((a) => <li key={a}>{a}</li>)}</ul></div>}
          <label className="campo">Mover a la derecha (mm)
            <input type="number" step="0.5" value={calib.x} onChange={(e) => setCalib({ ...calib, x: Number(e.target.value) || 0 })} /></label>
          <label className="campo">Mover hacia abajo (mm)
            <input type="number" step="0.5" value={calib.y} onChange={(e) => setCalib({ ...calib, y: Number(e.target.value) || 0 })} /></label>
          <span className="ayuda small muted">Si los datos salen corridos, ajustá y volvé a probar en una hoja común. Queda guardado en esta PC.</span>
          <label className="small"><input type="checkbox" checked={guia} onChange={(e) => setGuia(e.target.checked)} /> Ver el formulario de fondo</label>
          <button className="pri" onClick={() => window.print()}>Imprimir</button>
          <span className="small muted">Se imprimen solo los datos, nunca el fondo.</span>
        </div>
      </div>
    </>
  )
}
