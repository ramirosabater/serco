import type { Modulo, Perfil } from './tipos'

// Módulos del sistema. Cada usuario entra a los que tenga tildados en Configuración → Usuarios;
// los administradores, a todos. Después del ingreso, si entra a más de uno, elige en /inicio.
export interface InfoModulo { id: Modulo; titulo: string; icono: string; texto: string; inicio: string; color: string }
export const MODULOS: InfoModulo[] = [
  { id: 'residuos', titulo: 'Residuos peligrosos', icono: '🛢️', inicio: '/', color: '#0B8A22',
    texto: 'Manifiestos, ingreso a planta, viajes a disposición final, certificados, libros y reportes.' },
  { id: 'mantenimiento', titulo: 'Mantenimiento vehicular', icono: '🔧', inicio: '/mantenimiento', color: '#2F4F9E',
    texto: 'Vehículos, service por km o por fecha, órdenes de trabajo, km y combustible, repuestos y proveedores.' },
  { id: 'administracion', titulo: 'Administración', icono: '🧾', inicio: '/administracion', color: '#7A3E9D',
    texto: 'Compras, facturas y pagos a proveedores, facturación de los retiros y cobranzas.' },
  { id: 'seguridad', titulo: 'Seguridad e higiene', icono: '🦺', inicio: '/seguridad', color: '#B4530A',
    texto: 'Personal, entrega de EPP, capacitaciones, accidentes e incidentes, exámenes médicos y ART, inspecciones y matafuegos.' },
]

export function modulosDe(p: Perfil | null): Modulo[] {
  if (!p || p.rol === 'cliente') return []
  if (p.rol === 'admin') return MODULOS.map((m) => m.id)
  return (p.modulos?.length ? p.modulos : ['residuos' as Modulo]).filter((m) => MODULOS.some((x) => x.id === m))
}

/** Marca puesta al entrar con usuario y contraseña: lleva una vez a la pantalla de módulos */
export const MARCA_ELEGIR = 'sgrp-elegir-modulo'
/** Último módulo elegido en esta PC: al volver a abrir el sistema, arranca ahí */
export const ULTIMO_MODULO = 'sgrp-ultimo-modulo'
export function recordar(m: Modulo) { try { localStorage.setItem(ULTIMO_MODULO, m) } catch { /* sin almacenamiento */ } }
export function eleccionHecha() { try { sessionStorage.removeItem(MARCA_ELEGIR) } catch { /* sin almacenamiento */ } }
export function ultimo(): Modulo | null { try { return localStorage.getItem(ULTIMO_MODULO) as Modulo | null } catch { return null } }
export function hayQueElegir(): boolean { try { return sessionStorage.getItem(MARCA_ELEGIR) === '1' } catch { return false } }
export function pedirEleccion() { try { sessionStorage.setItem(MARCA_ELEGIR, '1') } catch { /* sin almacenamiento */ } }
