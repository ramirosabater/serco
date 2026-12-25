// Lo que comparten las pantallas de mantenimiento vehicular: tipos, formatos y piezas chicas.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

export interface Vehiculo {
  id: number; camion_id: number | null; tipo: 'camion' | 'camioneta' | 'auto' | 'otro'; dominio: string
  marca: string | null; modelo: string | null; anio: number | null; combustible: string; km_actual: number; km_fecha: string | null
  activo: boolean; notas: string | null
}
export interface PlanEstado {
  id: number; vehiculo_id: number; tarea: string; cada_km: number | null; cada_dias: number | null; ultimo_km: number | null
  ultima_fecha: string | null; notas: string | null; dominio: string; vehiculo_tipo: string; marca: string | null; modelo: string | null
  km_actual: number; vehiculo_activo: boolean; proximo_km: number | null; km_restantes: number | null; proxima_fecha: string | null
  dias_restantes: number | null; estado: 'vencido' | 'proximo' | 'al_dia' | 'sin_datos'
}
export interface OrdenVista {
  id: number; vehiculo_id: number; tipo: 'preventivo' | 'correctivo'; estado: 'abierta' | 'en_curso' | 'cerrada'; fecha: string
  fecha_cierre: string | null; km: number | null; falla: string | null; trabajo: string | null; proveedor_id: number | null
  costo_mano_obra: number; costo_externo: number; factura: string | null; dominio: string; vehiculo_tipo: string
  marca: string | null; modelo: string | null; taller: string | null; costo_repuestos: number; costo_total: number; tareas: string | null
}
export interface Proveedor { id: number; nombre: string; cuit: string | null; rubro: string | null; telefono: string | null; email: string | null; notas: string | null; activo: boolean }
export interface Repuesto { id: number; codigo: string | null; descripcion: string; unidad: string; stock: number; stock_minimo: number; costo: number | null; ubicacion: string | null; activo: boolean }

export const TIPOS_VEHICULO: Record<Vehiculo['tipo'], string> = { camion: 'Camión', camioneta: 'Camioneta', auto: 'Auto', otro: 'Otro' }
export const ESTADOS_ORDEN: Record<OrdenVista['estado'], string> = { abierta: 'Abierta', en_curso: 'En curso', cerrada: 'Cerrada' }

const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const nf1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 })
const pf = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 })
export const km = (n: number | null | undefined) => (n == null ? '—' : `${nf.format(n)} km`)
export const pesos = (n: number | null | undefined) => (n == null ? '—' : pf.format(Number(n)))
export const cant = (n: number | null | undefined) => (n == null ? '—' : nf1.format(Number(n)))
/** Fecha de hoy en Argentina (no la de Greenwich, que después de las 21 ya es mañana) */
export const hoyAR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())
export const fd = (s?: string | null) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '—')
export const nombreVehiculo = (v: { dominio: string; marca?: string | null; modelo?: string | null }) =>
  [v.dominio, [v.marca, v.modelo].filter(Boolean).join(' ')].filter(Boolean).join(' · ')
/** Texto vacío → null, número de un input → number o null */
export const tx = (s: string) => (s.trim() ? s.trim() : null)
export const nu = (s: string) => (s.trim() === '' ? null : Number(s.replace(/\./g, '').replace(',', '.')))

/** Cuánto falta para el service: en km y/o en días, como se lee en el taller */
export function falta(p: PlanEstado) {
  const partes: string[] = []
  if (p.km_restantes != null) partes.push(p.km_restantes <= 0 ? `pasado ${nf.format(-p.km_restantes)} km` : `faltan ${nf.format(p.km_restantes)} km`)
  if (p.dias_restantes != null) partes.push(p.dias_restantes <= 0 ? `vencido hace ${-p.dias_restantes} días` : `faltan ${p.dias_restantes} días`)
  return partes.join(' · ') || 'falta cargar cuándo se hizo por última vez'
}
export function PillEstado({ e }: { e: PlanEstado['estado'] }) {
  const t = { vencido: ['bad', 'Vencido'], proximo: ['haz', 'Próximo'], al_dia: ['ok', 'Al día'], sin_datos: ['', 'Sin datos'] }[e]
  return <span className={`pill ${t[0]}`}>{t[1]}</span>
}
export function PillOrden({ e }: { e: OrdenVista['estado'] }) {
  return <span className={`pill ${e === 'cerrada' ? 'ok' : e === 'en_curso' ? 'haz' : ''}`}>{ESTADOS_ORDEN[e]}</span>
}

/** Mensaje de error u ok arriba de un formulario */
export function Aviso({ error, ok }: { error?: string | null; ok?: string | null }) {
  if (error) return <div className="aviso bad" role="alert">{error}</div>
  if (ok) return <div className="aviso ok" role="status">{ok}</div>
  return null
}
/** Los errores de la base, en castellano */
export function textoError(m: string) {
  if (/mant_vehiculos_dominio_key|duplicate key.*dominio/.test(m)) return 'Ya hay un vehículo con ese dominio.'
  if (/mant_repuestos_codigo_key/.test(m)) return 'Ya hay un repuesto con ese código.'
  if (/mant_vehiculos_camion_id_key/.test(m)) return 'Ese camión ya está cargado como vehículo.'
  if (/row-level security|permission denied/.test(m)) return 'Tu usuario no puede cargar datos en mantenimiento (pedile al administrador que te habilite el módulo con rol de operador).'
  if (/foreign key.*mant_ordenes|violates foreign key/.test(m)) return 'No se puede borrar: tiene órdenes de trabajo o movimientos cargados. Podés darlo de baja.'
  if (/check constraint/.test(m)) return 'Revisá los números: hay un valor que no puede ser negativo o que falta.'
  return m
}

/** Avisa al encabezado que cambió algo (para actualizar los números de service vencido, órdenes y stock) */
export const avisarCambio = () => window.dispatchEvent(new Event('mant-cambio'))

/** Lista de vehículos activos para los selectores */
export function useVehiculos(soloActivos = true) {
  const [v, setV] = useState<Vehiculo[]>([])
  useEffect(() => {
    let q = supabase.from('mant_vehiculos').select('*').order('dominio')
    if (soloActivos) q = q.eq('activo', true)
    q.then(({ data }) => setV((data ?? []) as Vehiculo[]))
  }, [soloActivos])
  return v
}
export function useProveedores() {
  const [p, setP] = useState<Proveedor[]>([])
  useEffect(() => { supabase.from('mant_proveedores').select('*').eq('activo', true).order('nombre').then(({ data }) => setP((data ?? []) as Proveedor[])) }, [])
  return p
}

/** Plan típico para arrancar rápido (después se ajusta a cada vehículo) */
export const PLAN_TIPICO: { tarea: string; cada_km: number | null; cada_dias: number | null }[] = [
  { tarea: 'Cambio de aceite y filtro de aceite', cada_km: 10000, cada_dias: 180 },
  { tarea: 'Filtro de combustible', cada_km: 20000, cada_dias: 365 },
  { tarea: 'Filtro de aire', cada_km: 20000, cada_dias: 365 },
  { tarea: 'Revisión de frenos', cada_km: 30000, cada_dias: 365 },
  { tarea: 'Revisión de neumáticos y alineación', cada_km: 20000, cada_dias: 180 },
  { tarea: 'Engrase general', cada_km: 5000, cada_dias: 90 },
]
