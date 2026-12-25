import { useEffect, useRef, type ReactNode } from 'react'
import { BrowserRouter, Route, Routes, Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth/AuthProvider'
import Ingreso from './auth/Ingreso'
import Layout from './components/Layout'
import Tablero from './pages/Tablero'
import Manifiestos from './pages/Manifiestos'
import ManifiestoDetalle from './pages/ManifiestoDetalle'
import NuevoManifiesto from './pages/NuevoManifiesto'
import Vencimientos from './pages/Vencimientos'
import Planta from './pages/Planta'
import Reportes from './pages/Reportes'
import ImprimirManifiesto from './pages/ImprimirManifiesto'
import Etiquetas from './pages/Etiquetas'
import Agenda from './pages/Agenda'
import NacionDetalle from './pages/NacionDetalle'
import Configuracion from './pages/Configuracion'
import Logs from './pages/Logs'
import { PortalRetiros, PortalCertificados } from './pages/Portal'
import { PortalCuenta, PortalPedirRetiro } from './pages/PortalExtra'
import ElegirClave from './auth/ElegirClave'
import SubirCertificado from './pages/SubirCertificado'
import Privacidad from './pages/Privacidad'
import CertificadosSerco from './pages/CertificadosSerco'
import ImprimirCertificadoSerco from './pages/ImprimirCertificadoSerco'
import ImprimirAnexoNacion from './pages/ImprimirAnexoNacion'
import AltasLista from './pages/altas/AltasLista'
import AltasFicha from './pages/altas/AltasFicha'
import { devJwt } from './lib/supabase'
import { hayQueElegir, MODULOS, modulosDe, ultimo } from './lib/modulos'
import type { Modulo } from './lib/tipos'
import Inicio from './pages/Inicio'
import LayoutMant from './components/LayoutMant'
import MantTablero from './pages/mant/MantTablero'
import MantVehiculos from './pages/mant/MantVehiculos'
import MantVehiculo from './pages/mant/MantVehiculo'
import MantOrdenes from './pages/mant/MantOrdenes'
import MantOrden from './pages/mant/MantOrden'
import MantKm from './pages/mant/MantKm'
import MantRepuestos from './pages/mant/MantRepuestos'
import MantProveedores from './pages/mant/MantProveedores'
import LayoutAdm from './components/LayoutAdm'
import AdmTablero from './pages/adm/AdmTablero'
import AdmSolicitudes from './pages/adm/AdmSolicitudes'
import AdmOrdenes from './pages/adm/AdmOrdenes'
import AdmOrden from './pages/adm/AdmOrden'
import AdmProveedores from './pages/adm/AdmProveedores'
import AdmProveedor from './pages/adm/AdmProveedor'
import AdmFacturacion from './pages/adm/AdmFacturacion'
import AdmLiquidacion from './pages/adm/AdmLiquidacion'
import AdmFacturas from './pages/adm/AdmFacturas'
import AdmFacturaImprimir from './pages/adm/AdmFacturaImprimir'
import AdmPrecios from './pages/adm/AdmPrecios'
import AdmCobranzas from './pages/adm/AdmCobranzas'
import AdmCuentaCliente from './pages/adm/AdmCuentaCliente'
import AdmReciboImprimir from './pages/adm/AdmReciboImprimir'
import Retiros from './pages/retiros/Retiros'
import RetirosFrecuencias from './pages/retiros/RetirosFrecuencias'
import HojaRuta from './pages/retiros/HojaRuta'
import LayoutSyh from './components/LayoutSyh'
import SyhTablero from './pages/syh/SyhTablero'
import SyhPersonal from './pages/syh/SyhPersonal'
import SyhPersona from './pages/syh/SyhPersona'
import SyhEpp from './pages/syh/SyhEpp'
import SyhConstancia from './pages/syh/SyhConstancia'
import SyhCapacitaciones, { SyhCapacitacion } from './pages/syh/SyhCapacitaciones'
import SyhAccidentes, { SyhAccidente } from './pages/syh/SyhAccidentes'
import SyhSalud from './pages/syh/SyhSalud'
import SyhInspecciones, { SyhInspeccion } from './pages/syh/SyhInspecciones'
import SyhElementos from './pages/syh/SyhElementos'

/** Muestra la pantalla solo si el usuario entra a ese módulo; si no, lo lleva a la pantalla de módulos */
function ConModulo({ m, mods, children }: { m: Modulo; mods: Modulo[]; children: ReactNode }) {
  if (mods.includes(m)) return <>{children}</>
  return <Navigate to={mods.length ? MODULOS.find((x) => x.id === mods[0])!.inicio : '/inicio'} replace />
}

function Rutas() {
  const { cargando, perfil, sinPerfil, salir } = useAuth()
  const nav = useNavigate()
  const { pathname } = useLocation()
  const mods = modulosDe(perfil)
  // Una sola vez, al abrir el sistema: después de entrar con contraseña, la pantalla de módulos;
  // si no, arranca en el último módulo usado en esta PC.
  const decidido = useRef(false)
  useEffect(() => {
    if (decidido.current || !perfil || perfil.rol === 'cliente') return
    decidido.current = true
    if (hayQueElegir() && mods.length > 1) { if (pathname !== '/inicio') nav('/inicio', { replace: true }); return }
    if (pathname !== '/') return
    const u = ultimo()
    const destino = u && u !== 'residuos' && mods.includes(u) ? u : !mods.includes('residuos') && mods.length ? mods[0] : null
    if (destino) nav(MODULOS.find((x) => x.id === destino)!.inicio, { replace: true })
  }, [perfil]) // eslint-disable-line react-hooks/exhaustive-deps
  // Desde el mail de invitación o de "olvidé mi contraseña"
  if (window.location.pathname === '/elegir-clave') return <ElegirClave />
  // Desde el mail que le llega al chofer: página pública, sin usuario
  if (window.location.pathname.startsWith('/subir/')) return <SubirCertificado />
  // Política de privacidad: pública (la pide Google para el permiso del Drive)
  if (window.location.pathname === '/privacidad') return <Privacidad />
  if (cargando) return <p className="cargando" style={{ padding: 28 }}>Cargando…</p>
  if (sinPerfil) return (
    <div className="ingreso"><div className="card stack">
      <h1>Sin acceso</h1>
      <p>Tu usuario todavía no tiene permisos en el sistema. Pedile al administrador que te dé de alta.</p>
      {!devJwt && <button onClick={salir}>Salir</button>}
    </div></div>)
  if (!perfil) return <Ingreso />
  if (perfil.rol === 'cliente') return (
    <Routes>
      <Route path="portal/facturas/:id/imprimir" element={<AdmFacturaImprimir volver="/portal/cuenta" />} />
      <Route path="portal/recibos/:id/imprimir" element={<AdmReciboImprimir volver="/portal/cuenta" />} />
      <Route element={<Layout />}>
        <Route path="portal" element={<PortalRetiros />} />
        <Route path="portal/certificados" element={<PortalCertificados />} />
        <Route path="portal/pedir-retiro" element={<PortalPedirRetiro />} />
        <Route path="portal/cuenta" element={<PortalCuenta />} />
        <Route path="manifiestos/:id" element={<ManifiestoDetalle />} />
        <Route path="*" element={<Navigate to="/portal" replace />} />
      </Route>
    </Routes>
  )
  const res = (e: ReactNode) => <ConModulo m="residuos" mods={mods}>{e}</ConModulo>
  return (
    <Routes>
      <Route path="inicio" element={<Inicio />} />
      <Route path="mantenimiento" element={<ConModulo m="mantenimiento" mods={mods}><LayoutMant /></ConModulo>}>
        <Route index element={<MantTablero />} />
        <Route path="vehiculos" element={<MantVehiculos />} />
        <Route path="vehiculos/:id" element={<MantVehiculo />} />
        <Route path="ordenes" element={<MantOrdenes />} />
        <Route path="ordenes/:id" element={<MantOrden />} />
        <Route path="km" element={<MantKm />} />
        <Route path="repuestos" element={<MantRepuestos />} />
        <Route path="proveedores" element={<MantProveedores />} />
        <Route path="*" element={<p>No existe esta página. <Link to="/mantenimiento">Ir al tablero de mantenimiento</Link></p>} />
      </Route>
      <Route path="seguridad/personal/:id/constancia" element={<ConModulo m="seguridad" mods={mods}><SyhConstancia /></ConModulo>} />
      <Route path="seguridad" element={<ConModulo m="seguridad" mods={mods}><LayoutSyh /></ConModulo>}>
        <Route index element={<SyhTablero />} />
        <Route path="personal" element={<SyhPersonal />} />
        <Route path="personal/:id" element={<SyhPersona />} />
        <Route path="epp" element={<SyhEpp />} />
        <Route path="capacitaciones" element={<SyhCapacitaciones />} />
        <Route path="capacitaciones/:id" element={<SyhCapacitacion />} />
        <Route path="accidentes" element={<SyhAccidentes />} />
        <Route path="accidentes/:id" element={<SyhAccidente />} />
        <Route path="salud" element={<SyhSalud />} />
        <Route path="inspecciones" element={<SyhInspecciones />} />
        <Route path="inspecciones/:id" element={<SyhInspeccion />} />
        <Route path="elementos" element={<SyhElementos />} />
        <Route path="*" element={<p>No existe esta página. <Link to="/seguridad">Ir al tablero de seguridad e higiene</Link></p>} />
      </Route>
      <Route path="administracion/facturas/:id/imprimir" element={<ConModulo m="administracion" mods={mods}><AdmFacturaImprimir /></ConModulo>} />
      <Route path="administracion/recibos/:id/imprimir" element={<ConModulo m="administracion" mods={mods}><AdmReciboImprimir /></ConModulo>} />
      <Route path="administracion" element={<ConModulo m="administracion" mods={mods}><LayoutAdm /></ConModulo>}>
        <Route index element={<AdmTablero />} />
        <Route path="solicitudes" element={<AdmSolicitudes />} />
        <Route path="ordenes" element={<AdmOrdenes />} />
        <Route path="ordenes/:id" element={<AdmOrden />} />
        <Route path="proveedores" element={<AdmProveedores />} />
        <Route path="proveedores/:id" element={<AdmProveedor />} />
        <Route path="facturacion" element={<AdmFacturacion />} />
        <Route path="facturacion/:id" element={<AdmLiquidacion />} />
        <Route path="facturas" element={<AdmFacturas />} />
        <Route path="precios" element={<AdmPrecios />} />
        <Route path="cobranzas" element={<AdmCobranzas />} />
        <Route path="cobranzas/:id" element={<AdmCuentaCliente />} />
        <Route path="*" element={<p>No existe esta página. <Link to="/administracion">Ir al tablero de administración</Link></p>} />
      </Route>
      <Route path="retiros/hoja" element={res(<HojaRuta />)} />
      <Route element={res(<Layout />)}>
        <Route index element={<Tablero />} />
        <Route path="retiros" element={<Retiros />} />
        <Route path="retiros/frecuencias" element={<RetirosFrecuencias />} />
        <Route path="manifiestos" element={<Manifiestos />} />
        <Route path="manifiestos/nuevo" element={<NuevoManifiesto />} />
        <Route path="manifiestos/:id" element={<ManifiestoDetalle />} />
        <Route path="manifiestos/:id/imprimir" element={<ImprimirManifiesto />} />
        <Route path="manifiestos/:id/etiquetas" element={<Etiquetas />} />
        <Route path="planta" element={<Planta />} />
        <Route path="agenda" element={<Agenda />} />
        <Route path="nacion/:id" element={<NacionDetalle />} />
        <Route path="nacion/:id/imprimir" element={<ImprimirManifiesto viaje />} />
        <Route path="nacion/:id/anexo" element={<ImprimirAnexoNacion />} />
        <Route path="certificados-serco" element={<CertificadosSerco />} />
        <Route path="certificados-serco/:numero" element={<ImprimirCertificadoSerco />} />
        <Route path="vista-cliente" element={<PortalRetiros />} />
        <Route path="vista-cliente/certificados" element={<PortalCertificados />} />
        <Route path="vista-cliente/pedir-retiro" element={<PortalPedirRetiro />} />
        <Route path="vista-cliente/cuenta" element={<PortalCuenta />} />
        <Route path="reportes" element={<Navigate to="/reportes/producto" replace />} />
        <Route path="reportes/:tipo" element={<Reportes />} />
        <Route path="vencimientos" element={<Vencimientos />} />
        <Route path="altas" element={<Navigate to="/altas/camiones" replace />} />
        <Route path="altas/:entidad" element={<AltasLista />} />
        <Route path="altas/:entidad/:id" element={<AltasFicha />} />
        <Route path="configuracion" element={<Configuracion />} />
        <Route path="configuracion/logs" element={<Logs />} />
        <Route path="*" element={<p>No existe esta página. <Link to="/">Ir al tablero</Link></p>} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return <AuthProvider><BrowserRouter><Rutas /></BrowserRouter></AuthProvider>
}
