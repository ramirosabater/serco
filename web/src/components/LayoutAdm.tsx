import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { modulosDe, recordar } from '../lib/modulos'

// Encabezado del módulo de administración. Los números marcan lo que espera acción:
// solicitudes por aprobar, órdenes por recibir, facturas de proveedores vencidas, liquidaciones sin facturar
// y clientes con facturas vencidas.
export default function LayoutAdm() {
  const { perfil, salir } = useAuth()
  const { pathname } = useLocation()
  const [n, setN] = useState({ solicitudes: 0, ordenes: 0, vencidas: 0, borradores: 0, cobrar: 0 })
  const [cambios, setCambios] = useState(0)
  const aprueba = perfil?.rol === 'admin' || !!perfil?.aprueba_compras

  useEffect(() => { recordar('administracion') }, [])
  useEffect(() => { const f = () => setCambios((c) => c + 1); window.addEventListener('adm-cambio', f); return () => window.removeEventListener('adm-cambio', f) }, [])
  useEffect(() => {
    Promise.all([
      supabase.from('adm_solicitudes').select('id', { count: 'exact', head: true }).eq('estado', aprueba ? 'pendiente' : 'aprobada'),
      supabase.from('adm_ordenes_compra').select('id', { count: 'exact', head: true }).in('estado', ['emitida', 'recibida_parcial']),
      supabase.from('adm_facturas_proveedor_saldo').select('id', { count: 'exact', head: true }).eq('estado', 'vencida'),
      supabase.from('adm_liquidaciones').select('id', { count: 'exact', head: true }).eq('estado', 'borrador'),
      supabase.from('adm_cuenta_clientes').select('generador_id', { count: 'exact', head: true }).gt('vencido', 0.01),
    ]).then(([a, b, c, d, e]) => setN({ solicitudes: a.count ?? 0, ordenes: b.count ?? 0, vencidas: c.count ?? 0, borradores: d.count ?? 0, cobrar: e.count ?? 0 }))
  }, [pathname, cambios, aprueba])

  const b = (x: number) => (x ? <span className="badge">{x}</span> : null)
  return (
    <div className="adm">
      <header className="top">
        <Link to="/administracion" className="brand" aria-label="Tablero de administración"><img src="/serco-logo.png" alt="Serco Ambiental" /></Link>
        <span className="modulo-nombre"><span aria-hidden="true">🧾</span> Administración</span>
        <nav className="menu" aria-label="Secciones de administración">
          <NavLink to="/administracion" end>Tablero</NavLink>
          <NavLink to="/administracion/solicitudes" title={aprueba ? 'Solicitudes de compra por aprobar' : 'Solicitudes aprobadas para comprar'}>Solicitudes{b(n.solicitudes)}</NavLink>
          <NavLink to="/administracion/ordenes" title="Órdenes de compra (las que faltan recibir)">Órdenes{b(n.ordenes)}</NavLink>
          <NavLink to="/administracion/proveedores" title="Proveedores, sus facturas y pagos (las vencidas)">Proveedores{b(n.vencidas)}</NavLink>
          <NavLink to="/administracion/facturacion" title="Liquidaciones sin facturar">Facturación{b(n.borradores)}</NavLink>
          <NavLink to="/administracion/facturas" title="Facturas electrónicas emitidas">Facturas</NavLink>
          <NavLink to="/administracion/cobranzas" title="Cuenta corriente de los clientes (los que tienen facturas vencidas)">Cobranzas{b(n.cobrar)}</NavLink>
          <NavLink to="/administracion/precios">Precios</NavLink>
        </nav>
        <div className="usuario">
          {modulosDe(perfil).length > 1 && <Link to="/inicio" className="cambiar-modulo" title="Ir a otro módulo"><span aria-hidden="true">▦</span> Módulos</Link>}
          <span>{perfil?.nombre}</span>
          <button onClick={salir}>Salir</button>
        </div>
      </header>
      <main><Outlet /></main>
    </div>
  )
}
