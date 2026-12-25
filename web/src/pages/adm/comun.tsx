// Lo que comparten las pantallas de administración.
import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'

export { Aviso, fd, hoyAR, nu, pesos, tx, cant } from '../mant/comun'

export interface Proveedor { id: number; nombre: string; cuit: string | null; rubro: string | null; telefono: string | null; email: string | null
  notas: string | null; activo: boolean; condicion_iva: string | null; cbu: string | null; alias_cbu: string | null; plazo_pago_dias: number | null }
export interface Cliente { id: number; nombre: string; cuit: string | null; condicion_iva: string | null }

export const AREAS: Record<string, string> = { taller: 'Taller', planta: 'Planta', administracion: 'Administración', otro: 'Otro' }
export const EST_SOLICITUD: Record<string, [string, string]> = {
  pendiente: ['haz', 'Pendiente de aprobación'], aprobada: ['ok', 'Aprobada'], rechazada: ['bad', 'Rechazada'], comprada: ['', 'Con orden de compra'], anulada: ['', 'Anulada'],
}
export const EST_OC: Record<string, [string, string]> = { emitida: ['haz', 'Por recibir'], recibida_parcial: ['haz', 'Recibida en parte'], recibida: ['ok', 'Recibida'], anulada: ['', 'Anulada'] }
export const EST_FACT_PROV: Record<string, [string, string]> = { pendiente: ['', 'Pendiente'], parcial: ['haz', 'Pagada en parte'], vencida: ['bad', 'Vencida'], pagada: ['ok', 'Pagada'] }
export const EST_LIQ: Record<string, [string, string]> = { borrador: ['haz', 'Borrador'], emitiendo: ['haz', 'Emitiendo…'], facturada: ['ok', 'Facturada'], anulada: ['', 'Anulada'] }
export const CONDICION_IVA: Record<string, string> = { RI: 'Responsable inscripto', MT: 'Monotributo', EX: 'Exento', CF: 'Consumidor final' }
export const CBTE: Record<number, string> = { 1: 'Factura A', 3: 'Nota de crédito A', 6: 'Factura B', 8: 'Nota de crédito B', 11: 'Factura C', 13: 'Nota de crédito C' }
export const MEDIOS: Record<string, string> = { transferencia: 'Transferencia', cheque: 'Cheque', echeq: 'eCheq', efectivo: 'Efectivo', otro: 'Otro' }

export const Pill = ({ e, mapa }: { e: string; mapa: Record<string, [string, string]> }) => <span className={`pill ${mapa[e]?.[0] ?? ''}`}>{mapa[e]?.[1] ?? e}</span>
export const nroCbte = (pv: number, n: number | null) => `${String(pv).padStart(5, '0')}-${String(n ?? 0).padStart(8, '0')}`
export const cuitF = (c: string | null | undefined) => { const d = (c ?? '').replace(/\D/g, ''); return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : c ?? '—' }
/** Primer y último día de un mes AAAA-MM */
export const rangoMes = (m: string) => { const [a, mm] = m.split('-').map(Number); const ult = new Date(Date.UTC(a, mm, 0)).getUTCDate(); return [`${m}-01`, `${m}-${String(ult).padStart(2, '0')}`] as const }
export const mesAnterior = (hoy: string) => { const [a, m] = hoy.split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}` }

export const avisarCambio = () => window.dispatchEvent(new Event('adm-cambio'))

export function textoError(m: string) {
  if (/adm_facturas_proveedor_unica/.test(m)) return 'Esa factura del proveedor ya está cargada.'
  if (/adm_liquidacion_manifiestos_manifiesto_id_key/.test(m)) return 'Alguno de esos manifiestos ya está en otra liquidación.'
  if (/row-level security|permission denied/.test(m)) return 'Tu usuario no puede cargar en administración (hace falta el módulo habilitado con rol de operador).'
  if (/violates foreign key/.test(m)) return 'No se puede borrar: tiene movimientos asociados.'
  return m
}

/** ¿El usuario aprueba compras? (administradores y quien tenga tildado "aprueba compras") */
export function useAprueba() {
  const { perfil } = useAuth()
  return perfil?.rol === 'admin' || !!perfil?.aprueba_compras
}
export function useProveedores(todos = false) {
  const [p, setP] = useState<Proveedor[]>([])
  useEffect(() => {
    let q = supabase.from('mant_proveedores').select('*').order('nombre')
    if (!todos) q = q.eq('activo', true)
    q.then(({ data }) => setP((data ?? []) as Proveedor[]))
  }, [todos])
  return p
}

/** Buscador de clientes (generadores) por nombre o CUIT */
export function BuscarCliente({ valor, cambiar, etiqueta = 'Cliente' }: { valor: Cliente | null; cambiar: (c: Cliente | null) => void; etiqueta?: string }) {
  const [txt, setTxt] = useState('')
  const [lista, setLista] = useState<Cliente[]>([])
  useEffect(() => {
    if (valor || txt.trim().length < 2) { setLista([]); return }
    const t = setTimeout(() => {
      const d = txt.replace(/\D/g, '')
      supabase.from('generadores').select('id, nombre, cuit, condicion_iva').eq('activo', true)
        .or(`nombre.ilike.%${txt.trim().replace(/[%,()]/g, ' ')}%${d.length >= 4 ? `,cuit.ilike.%${d}%` : ''}`).order('nombre').limit(12)
        .then(({ data }) => setLista((data ?? []) as Cliente[]))
    }, 250)
    return () => clearTimeout(t)
  }, [txt, valor])
  if (valor) return (
    <div className="campo"><span>{etiqueta}</span>
      <div className="bar" style={{ margin: 0 }}><b>{valor.nombre}</b><span className="small muted">{cuitF(valor.cuit)}</span><button type="button" className="link small" onClick={() => { cambiar(null); setTxt('') }}>Cambiar</button></div></div>)
  return (
    <label className="campo">{etiqueta}
      <input value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="Nombre o CUIT del cliente" />
      {lista.length > 0 && <div className="sugerencias">{lista.map((c) => (
        <button type="button" key={c.id} onClick={() => cambiar(c)}><b>{c.nombre}</b> <span className="small muted">{cuitF(c.cuit)}</span></button>))}</div>}
    </label>)
}
