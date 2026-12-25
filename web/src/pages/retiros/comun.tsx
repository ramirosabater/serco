// Lo que comparten las pantallas de programación de retiros.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

export interface Retiro {
  id: number; generador_id: number; direccion: string | null; fecha: string | null; franja: string; estado: string; origen: string; frecuencia_id: number | null
  camion_id: number | null; chofer_id: number | null; orden: number | null; previstos: { corriente_id: number; um: string; cantidad?: number | null }[]
  contenedores: string | null; contacto: string | null; telefono: string | null; fecha_deseada: string | null; observaciones: string | null; notas: string | null
  motivo: string | null; manifiesto_id: number | null; avisado_cliente: string | null; creado: string
  cliente: string; cuit: string | null; contacto_ver: string | null; telefono_ver: string | null; cliente_email: string | null; direccion_ver: string | null; ciudad: string | null
  patente: string | null; chofer: string | null; manifiesto_numero: string | null; corrientes: string | null
}
export interface Flota { id: number; nombre: string; transportista_id: number }
export interface CorrienteR { id: number; codigo: string; descripcion: string | null; um: string | null }

export const ORIGEN: Record<string, string> = { oficina: 'Oficina', portal: 'Portal', frecuencia: 'Frecuencia fija' }
export const UMS: Record<string, string> = { KGS: 'kg', LTS: 'l', MS3: 'm³', UNI: 'u.' }
export const cantidades = (r: Pick<Retiro, 'previstos'>, cs: CorrienteR[]) =>
  r.previstos.map((x) => `${cs.find((c) => c.id === x.corriente_id)?.codigo ?? ''}${x.cantidad ? ` ${x.cantidad} ${UMS[x.um] ?? x.um}` : ''}`).filter((s) => s.trim()).join(' · ')

/** Camiones y choferes activos (de todos los transportistas; primero los de Serco) */
export function useFlota() {
  const [camiones, setCamiones] = useState<Flota[]>([])
  const [choferes, setChoferes] = useState<Flota[]>([])
  useEffect(() => {
    supabase.from('camiones').select('id, patente, transportista_id').eq('activo', true).order('patente')
      .then(({ data }) => setCamiones((data ?? []).map((c) => ({ id: c.id, nombre: c.patente, transportista_id: c.transportista_id }))))
    supabase.from('choferes').select('id, nombre, transportista_id').eq('activo', true).order('nombre')
      .then(({ data }) => setChoferes((data ?? []) as Flota[]))
  }, [])
  return { camiones, choferes }
}
export function useCorrientes() {
  const [c, setC] = useState<CorrienteR[]>([])
  useEffect(() => { supabase.from('corrientes').select('id, codigo, descripcion, um').eq('activa', true).order('codigo').then(({ data }) => setC((data ?? []) as CorrienteR[])) }, [])
  return c
}

/** Fecha AAAA-MM-DD sumando días */
export const sumarDias = (s: string, n: number) => { const [a, m, d] = s.split('-').map(Number); const x = new Date(Date.UTC(a, m - 1, d + n)); return x.toISOString().slice(0, 10) }
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
export const diaSemana = (s: string) => DIAS[new Date(s + 'T12:00:00Z').getUTCDay()]

/** Enlace de Google Maps con el recorrido del día (salida, paradas en orden y vuelta) */
export function urlRecorrido(origen: string, paradas: string[]) {
  const l = paradas.filter(Boolean).map((p) => `${p}, Argentina`)
  if (!l.length) return null
  const o = origen || l[0]
  const q = new URLSearchParams({ api: '1', origin: o, destination: origen || l[l.length - 1], travelmode: 'driving' })
  const medio = origen ? l : l.slice(1, -1)
  if (medio.length) q.set('waypoints', medio.slice(0, 9).join('|'))
  return `https://www.google.com/maps/dir/?${q.toString()}`
}
