// Tipos de las tablas y vistas que usa la app.
// Cuando el proyecto Supabase esté creado, reemplazar por los generados:
//   npx supabase gen types typescript --project-id <proyecto> > src/lib/database.types.ts

export type Rol = 'admin' | 'operador' | 'consulta' | 'cliente'
export type UM = 'KGS' | 'LTS' | 'MS3'
export type EstadoResiduo = 'almacenado' | 'en_transito' | 'disposicion_final'

export type Modulo = 'residuos' | 'mantenimiento' | 'administracion' | 'seguridad'
export interface Perfil { id: string; nombre: string; rol: Rol; activo: boolean; modulos?: Modulo[] | null; aprueba_compras?: boolean | null }

export interface Item {
  id: number
  corriente_id: number
  contenedor: string | null
  cantidad: number
  cant_estimada?: number | null
  um: UM
  estado: EstadoResiduo
  fecha_entrega_df: string | null
  /** Cantidad salvada con * (valor anterior y fecha) */
  salvado?: string | null
  corrientes?: { codigo: string; descripcion: string | null } | null
  manifiestos_nacion?: { id: number; numero: string; fecha: string; escaneo?: string | null; operadores?: { nombre: string } | null } | null
  certificados?: { id: number; numero: string; fecha: string; archivo: string | null; enviado_cliente?: string | null; operadores?: { nombre: string } | null } | null
}

export interface Manifiesto {
  id: number
  numero: string
  fecha: string
  tipo: 'azul' | 'rosa'
  anulado: boolean
  anulado_motivo: string | null
  /** Si está cargado, es el formulario del viaje (Manifiesto Nación) que el Access cargaba como retiro: no cuenta en estadísticas */
  viaje_id?: number | null
  direccion_retiro: string | null
  nota: string | null
  escaneo: string | null
  validacion_omitida?: string | null
  instrucciones?: Instrucciones | null
  /** Etapa guardada en la base: 0 iniciado, 1 almacenado, 2 en tránsito, 3 dispuesto, 4 certificado entregado */
  etapa?: number
  creado?: string
  ingreso_planta?: string | null
  /** Corrientes elegidas al emitir (paso 1): se imprimen en la sección 3 y se cargan al entrar a planta */
  residuos_previstos?: { corriente_id: number; um: UM }[] | null
  generadores?: { id: number; nombre: string; cuit: string | null } | null
  generadores_principales?: { nombre: string } | null
  transportistas?: { id: number; nombre: string } | null
  choferes?: { nombre: string } | null
  camiones?: { patente: string } | null
  manifiesto_items?: Item[]
}

export interface Alerta {
  tipo: 'camion' | 'chofer' | 'generador' | 'transportista' | 'operador' | 'planta'
  id: number
  nombre: string
  documento: string
  vto: string | null
  dias: number | null
  estado: 'sin_cargar' | 'vencido' | 'por_vencer' | 'vigente'
}

export interface Opcion { id: number; nombre: string }

/** Bloque 4 del formulario azul: instrucciones de manipulación */
export interface Instrucciones {
  inhalacion: 'Baja' | 'Media' | 'Alta'
  dermica: 'Baja' | 'Media' | 'Alta'
  oral: 'Baja' | 'Media' | 'Alta'
  /** inflamabilidad, reactividad, toxicidad, instrucciones especiales */
  peligros: [boolean, boolean, boolean, boolean]
  /** manipulación, contingencia, rol de emergencia, hoja de ruta, rutas alternativas */
  instructivos: [boolean, boolean, boolean, boolean, boolean]
}
