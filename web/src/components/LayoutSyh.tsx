import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { modulosDe, recordar } from '../lib/modulos'

// Encabezado del módulo de seguridad e higiene. El número del tablero marca lo vencido;
// el de accidentes, los que siguen abiertos; el de inspecciones, los hallazgos sin resolver.
export default function LayoutSyh() {
  const { perfil, salir } = useAuth()
  const { pathname } = useLocation()
  const [n, setN] = useState({ vencidos: 0, abiertos: 0, hallazgos: 0 })
  const [cambios, setCambios] = useState(0)
  useEffect(() => { recordar('seguridad') }, [])
  useEffect(() => { const f = () => setCambios((c) => c + 1); window.addEventListener('syh-cambio', f); return () => window.removeEventListener('syh-cambio', f) }, [])
  useEffect(() => {
    Promise.all([
      supabase.from('syh_vencimientos').select('ref_id', { count: 'exact', head: true }).eq('estado', 'vencido'),
      supabase.from('syh_accidentes').select('id', { count: 'exact', head: true }).neq('estado', 'cerrado'),
      supabase.from('syh_inspeccion_items').select('id', { count: 'exact', head: true }).eq('estado', 'mal').eq('resuelto', false),
    ]).then(([a, b, c]) => setN({ vencidos: a.count ?? 0, abiertos: b.count ?? 0, hallazgos: c.count ?? 0 }))
  }, [pathname, cambios])
  const b = (x: number) => (x ? <span className="badge">{x}</span> : null)
  return (
    <div className="seg">
      <header className="top">
        <Link to="/seguridad" className="brand" aria-label="Tablero de seguridad e higiene"><img src="/serco-logo.png" alt="Serco Ambiental" /></Link>
        <span className="modulo-nombre"><span aria-hidden="true">🦺</span> Seguridad e higiene</span>
        <nav className="menu" aria-label="Secciones de seguridad e higiene">
          <NavLink to="/seguridad" end title="Lo que vence y lo que está vencido">Tablero{b(n.vencidos)}</NavLink>
          <NavLink to="/seguridad/personal">Personal</NavLink>
          <NavLink to="/seguridad/epp" title="Entrega de ropa y elementos de protección personal">EPP</NavLink>
          <NavLink to="/seguridad/capacitaciones">Capacitaciones</NavLink>
          <NavLink to="/seguridad/accidentes" title="Accidentes, incidentes y derrames (los abiertos)">Accidentes{b(n.abiertos)}</NavLink>
          <NavLink to="/seguridad/salud" title="Exámenes médicos, ART y seguros">Salud y ART</NavLink>
          <NavLink to="/seguridad/inspecciones" title="Inspecciones y hallazgos sin resolver">Inspecciones{b(n.hallazgos)}</NavLink>
          <NavLink to="/seguridad/elementos" title="Matafuegos, kits antiderrame y botiquines">Matafuegos</NavLink>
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
