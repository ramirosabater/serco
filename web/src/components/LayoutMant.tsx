import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { modulosDe, recordar } from '../lib/modulos'

// Encabezado del módulo de mantenimiento vehicular. Los números marcan lo que espera acción:
// service vencido, órdenes abiertas y repuestos por debajo del mínimo.
export default function LayoutMant() {
  const { perfil, salir } = useAuth()
  const { pathname } = useLocation()
  const [n, setN] = useState({ service: 0, ordenes: 0, stock: 0 })

  useEffect(() => { recordar('mantenimiento') }, [])
  const [cambios, setCambios] = useState(0)
  useEffect(() => { const f = () => setCambios((c) => c + 1); window.addEventListener('mant-cambio', f); return () => window.removeEventListener('mant-cambio', f) }, [])
  useEffect(() => {
    Promise.all([
      supabase.from('mant_planes_estado').select('id', { count: 'exact', head: true }).eq('estado', 'vencido').eq('vehiculo_activo', true),
      supabase.from('mant_ordenes').select('id', { count: 'exact', head: true }).neq('estado', 'cerrada'),
      supabase.from('mant_repuestos').select('stock, stock_minimo').eq('activo', true).gt('stock_minimo', 0),
    ]).then(([a, b, c]) => setN({
      service: a.count ?? 0, ordenes: b.count ?? 0,
      stock: (c.data ?? []).filter((r: { stock: number; stock_minimo: number }) => Number(r.stock) < Number(r.stock_minimo)).length,
    }))
  }, [pathname, cambios])

  const b = (x: number) => (x ? <span className="badge">{x}</span> : null)
  return (
    <div className="mant">
      <header className="top">
        <Link to="/mantenimiento" className="brand" aria-label="Tablero de mantenimiento"><img src="/serco-logo.png" alt="Serco Ambiental" /></Link>
        <span className="modulo-nombre"><span aria-hidden="true">🔧</span> Mantenimiento</span>
        <nav className="menu" aria-label="Secciones de mantenimiento">
          <NavLink to="/mantenimiento" end>Tablero{b(n.service)}</NavLink>
          <NavLink to="/mantenimiento/ordenes">Órdenes de trabajo{b(n.ordenes)}</NavLink>
          <NavLink to="/mantenimiento/vehiculos">Vehículos</NavLink>
          <NavLink to="/mantenimiento/km">Km y combustible</NavLink>
          <NavLink to="/mantenimiento/repuestos">Repuestos{b(n.stock)}</NavLink>
          <NavLink to="/mantenimiento/proveedores">Proveedores</NavLink>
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
