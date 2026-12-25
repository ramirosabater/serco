// Lo que comparten las pantallas de seguridad e higiene.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { abrirArchivo, subirArchivo } from '../../lib/archivos'

export { Aviso, fd, hoyAR, tx, nu } from '../mant/comun'

export interface Persona { id: number; nombre: string; dni: string | null; cuil: string | null; puesto: string | null; sector: string; fecha_ingreso: string | null
  chofer_id: number | null; telefono: string | null; email: string | null; talle_ropa: string | null; talle_calzado: string | null; activo: boolean; notas: string | null }
export interface Vto { tipo: string; ref_id: number; nombre: string; detalle: string; vence: string | null; dias: number | null; estado: 'vencido' | 'por_vencer' | 'al_dia' | 'sin_cargar'; link: string }

export const SECTORES: Record<string, string> = { planta: 'Planta', transporte: 'Transporte', taller: 'Taller', oficina: 'Oficina', otro: 'Otro' }
export const TIPOS_ACC: Record<string, string> = { accidente: 'Accidente de trabajo', in_itinere: 'Accidente in itinere', incidente: 'Incidente', casi_accidente: 'Casi accidente',
  derrame: 'Derrame', incendio: 'Incendio', enfermedad_profesional: 'Enfermedad profesional' }
export const GRAVEDAD: Record<string, string> = { sin_lesion: 'Sin lesión', leve: 'Leve', moderada: 'Moderada', grave: 'Grave', mortal: 'Mortal' }
export const EST_ACC: Record<string, [string, string]> = { abierto: ['bad', 'Abierto'], en_investigacion: ['haz', 'En investigación'], cerrado: ['ok', 'Cerrado'] }
export const TIPOS_EXAMEN: Record<string, string> = { preocupacional: 'Preocupacional', periodico: 'Periódico', egreso: 'Egreso', retorno: 'Retorno al trabajo', cambio_tareas: 'Cambio de tareas', otro: 'Otro' }
export const RESULTADO: Record<string, [string, string]> = { apto: ['ok', 'Apto'], apto_restricciones: ['haz', 'Apto con restricciones'], no_apto: ['bad', 'No apto'], pendiente: ['', 'Pendiente'] }
export const TIPOS_SEGURO: Record<string, string> = { art: 'ART', vida_obligatorio: 'Seguro de vida obligatorio', accidentes_personales: 'Accidentes personales',
  responsabilidad_civil: 'Responsabilidad civil', ambiental: 'Seguro ambiental', otro: 'Otro' }
export const TIPOS_ELEMENTO: Record<string, string> = { matafuego: 'Matafuego', kit_antiderrame: 'Kit antiderrame', botiquin: 'Botiquín', lavaojos: 'Ducha o lavaojos', otro: 'Otro' }
export const TIPO_VTO: Record<string, string> = { examen: 'Examen médico', capacitacion: 'Capacitación', epp: 'Recambio de EPP', seguro: 'Seguro', elemento: 'Elemento', accion: 'Acción correctiva', hallazgo: 'Hallazgo de inspección' }

export const Pill = ({ e, mapa }: { e: string; mapa: Record<string, [string, string]> }) => <span className={`pill ${mapa[e]?.[0] ?? ''}`}>{mapa[e]?.[1] ?? e}</span>
export function PillVto({ v }: { v: Pick<Vto, 'estado' | 'dias'> }) {
  if (v.estado === 'vencido') return <span className="pill bad">Vencido{v.dias != null ? ` hace ${-v.dias} días` : ''}</span>
  if (v.estado === 'por_vencer') return <span className="pill haz">{v.dias === 0 ? 'Vence hoy' : `Vence en ${v.dias} días`}</span>
  if (v.estado === 'sin_cargar') return <span className="pill bad">Falta</span>
  return <span className="pill ok">Al día</span>
}
/** Estado de una fecha de vencimiento suelta */
export function estadoFecha(vence: string | null, avisoDias = 30): Pick<Vto, 'estado' | 'dias'> {
  if (!vence) return { estado: 'sin_cargar', dias: null }
  const hoy = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date()) + 'T00:00:00Z')
  const dias = Math.round((new Date(vence + 'T00:00:00Z').getTime() - hoy.getTime()) / 864e5)
  return { estado: dias < 0 ? 'vencido' : dias <= avisoDias ? 'por_vencer' : 'al_dia', dias }
}

export const avisarCambio = () => window.dispatchEvent(new Event('syh-cambio'))
export function textoError(m: string) {
  if (/syh_personas_dni/.test(m)) return 'Ya hay una persona cargada con ese DNI.'
  if (/syh_personas_chofer_id_key/.test(m)) return 'Ese chofer ya está en el personal.'
  if (/syh_capacitacion_asistentes_pkey/.test(m)) return 'Esa persona ya está en la lista de asistentes.'
  if (/row-level security|permission denied/.test(m)) return 'Tu usuario no puede cargar en seguridad e higiene (hace falta el módulo habilitado con rol de operador).'
  if (/violates foreign key/.test(m)) return 'No se puede borrar: tiene registros asociados. Podés darlo de baja.'
  return m
}

export function usePersonas(soloActivas = true) {
  const [p, setP] = useState<Persona[]>([])
  useEffect(() => {
    let q = supabase.from('syh_personas').select('*').order('nombre')
    if (soloActivas) q = q.eq('activo', true)
    q.then(({ data }) => setP((data ?? []) as Persona[]))
  }, [soloActivas])
  return p
}

/** Campo para subir el escaneo (constancia, apto, póliza…) y abrir el que ya está */
export function Escaneo({ valor, carpeta, cambiar, etiqueta = 'Escaneo' }: { valor: string | null; carpeta: string; cambiar: (ruta: string | null) => void; etiqueta?: string }) {
  const [subiendo, setSubiendo] = useState(false)
  const [error, setError] = useState('')
  async function subir(f: File | undefined) {
    if (!f) return
    setSubiendo(true); setError('')
    const ext = (f.name.split('.').pop() ?? 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '')
    const { guardado, error } = await subirArchivo(`seguridad/${carpeta}/${Date.now()}.${ext}`, f)
    setSubiendo(false)
    if (error) setError(error); else cambiar(guardado)
  }
  return (
    <div className="campo"><span>{etiqueta}</span>
      <div className="bar" style={{ margin: 0 }}>
        {valor && <button type="button" className="small" onClick={() => abrirArchivo(valor, setError)}>Ver el archivo</button>}
        <label className="small"><input type="file" accept="application/pdf,image/*" onChange={(e) => subir(e.target.files?.[0])} disabled={subiendo} /> {subiendo ? 'Subiendo…' : valor ? 'Reemplazar' : ''}</label>
      </div>
      {error && <span className="ayuda txt-bad">{error}</span>}
    </div>)
}
