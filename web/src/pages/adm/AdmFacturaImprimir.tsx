import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { supabase } from '../../lib/supabase'
import { cant, CBTE, CONDICION_IVA, cuitF, fd, nroCbte, pesos } from './comun'

interface Fact { id: number; liquidacion_id: number | null; tipo_cbte: number; punto_venta: number; numero: number; fecha: string; serv_desde: string | null; serv_hasta: string | null
  vencimiento_pago: string | null; cliente_nombre: string; cliente_cuit: string | null; cliente_condicion: string | null; cliente_domicilio: string | null; doc_tipo: number
  neto: number; alicuota_iva: number; iva: number; total: number; cae: string; cae_vto: string | null; ambiente: string; factura_asociada_id: number | null }
interface Item { descripcion: string; cantidad: number; unidad: string | null; precio_unitario: number | null; importe: number }

const LETRA: Record<number, string> = { 1: 'A', 3: 'A', 6: 'B', 8: 'B', 11: 'C', 13: 'C' }
const unidad = (u: string | null) => (u === 'KGS' ? 'kg' : u === 'LTS' ? 'l' : u === 'MS3' ? 'm³' : u ?? '')

// Factura electrónica impresa (A4), con el QR y el CAE que exige ARCA.
export default function AdmFacturaImprimir({ volver = '/administracion/facturas' }: { volver?: string }) {
  const { id } = useParams()
  const [f, setF] = useState<Fact | null | undefined>(undefined)
  const [items, setItems] = useState<Item[]>([])
  const [emisor, setEmisor] = useState<Record<string, string>>({})
  const [asociada, setAsociada] = useState<{ tipo_cbte: number; punto_venta: number; numero: number; fecha: string } | null>(null)
  const [qr, setQr] = useState('')

  useEffect(() => {
    supabase.from('adm_facturas').select('*').eq('id', Number(id)).eq('estado', 'autorizada').maybeSingle().then(({ data }) => {
      setF(data as Fact | null)
      if (data?.liquidacion_id) supabase.from('adm_liquidacion_items').select('descripcion, cantidad, unidad, precio_unitario, importe').eq('liquidacion_id', data.liquidacion_id).order('orden').order('id').then(({ data: it }) => setItems((it ?? []) as Item[]))
      if (data?.factura_asociada_id) supabase.from('adm_facturas').select('tipo_cbte, punto_venta, numero, fecha').eq('id', data.factura_asociada_id).maybeSingle().then(({ data: a }) => setAsociada(a))
    })
    supabase.from('parametros').select('clave, valor').like('clave', 'fact_%').then(({ data }) => setEmisor(Object.fromEntries((data ?? []).map((p) => [p.clave, String(p.valor ?? '')]))))
  }, [id])

  useEffect(() => {
    if (!f || !emisor.fact_cuit) return
    const datos = { ver: 1, fecha: f.fecha, cuit: Number(emisor.fact_cuit.replace(/\D/g, '')), ptoVta: f.punto_venta, tipoCmp: f.tipo_cbte, nroCmp: f.numero, importe: Number(Number(f.total).toFixed(2)),
      moneda: 'PES', ctz: 1, tipoDocRec: f.doc_tipo, nroDocRec: Number(f.cliente_cuit ?? 0), tipoCodAut: 'E', codAut: Number(f.cae) }
    QRCode.toDataURL('https://www.afip.gob.ar/fe/qr/?p=' + btoa(JSON.stringify(datos)), { margin: 0, width: 220 }).then(setQr)
  }, [f, emisor.fact_cuit])

  useEffect(() => { document.body.classList.add('modo-factura'); return () => document.body.classList.remove('modo-factura') }, [])
  if (f === undefined) return <p className="cargando" style={{ padding: 28 }}>Cargando…</p>
  if (f === null) return <p style={{ padding: 28 }}>No existe esa factura autorizada. <Link to={volver}>Volver</Link></p>
  const letra = LETRA[f.tipo_cbte], discrimina = letra === 'A'
  const titulo = CBTE[f.tipo_cbte].replace(/ [ABC]$/, '').toUpperCase()
  const porIva = (n: number | null) => (n == null ? null : discrimina ? n : Math.round(n * (1 + Number(f.alicuota_iva) / 100) * 100) / 100)

  return (
    <>
      <div className="no-imprimir barra-factura">
        <Link to={volver}>{volver === '/administracion/facturas' ? '← Facturas emitidas' : '← Volver'}</Link>
        <button className="pri" onClick={() => window.print()}>Imprimir o guardar en PDF</button>
        {f.ambiente !== 'produccion' && <span className="ambiente-prueba">Comprobante de prueba (homologación): no tiene validez fiscal</span>}
      </div>
      <div className="factura">
        {f.ambiente !== 'produccion' && <div className="marca-prueba">SIN VALIDEZ FISCAL · PRUEBA</div>}
        <div className="f-cab">
          <div className="f-emisor">
            <img src="/serco-logo.png" alt="" />
            <b>{emisor.fact_razon_social || 'SERCO AMBIENTAL S.A.'}</b>
            <span>{emisor.fact_domicilio}</span>
            <span>{CONDICION_IVA[emisor.fact_condicion_iva || 'RI'] ?? 'Responsable inscripto'}</span>
          </div>
          <div className="f-letra"><b>{letra}</b><span>COD. {String(f.tipo_cbte).padStart(2, '0')}</span></div>
          <div className="f-datos">
            <b className="f-titulo">{titulo}</b>
            <span>Punto de venta: <b>{String(f.punto_venta).padStart(5, '0')}</b> &nbsp; Comp. Nº: <b>{String(f.numero).padStart(8, '0')}</b></span>
            <span>Fecha de emisión: <b>{fd(f.fecha)}</b></span>
            <span>CUIT: {cuitF(emisor.fact_cuit)}</span>
            <span>Ingresos brutos: {emisor.fact_iibb || '—'}</span>
            <span>Inicio de actividades: {fd(emisor.fact_inicio_actividades || null)}</span>
          </div>
        </div>
        <div className="f-periodo">
          <span>Período facturado desde: <b>{fd(f.serv_desde)}</b> hasta: <b>{fd(f.serv_hasta)}</b></span>
          <span>Vencimiento para el pago: <b>{fd(f.vencimiento_pago)}</b></span>
        </div>
        <div className="f-cliente">
          <span>{f.doc_tipo === 80 ? 'CUIT' : 'Documento'}: <b>{f.doc_tipo === 80 ? cuitF(f.cliente_cuit) : f.cliente_cuit || '—'}</b></span>
          <span>Razón social: <b>{f.cliente_nombre}</b></span>
          <span>Condición frente al IVA: <b>{CONDICION_IVA[f.cliente_condicion ?? 'RI']}</b></span>
          <span>Domicilio: <b>{f.cliente_domicilio ?? '—'}</b></span>
          <span>Condición de venta: <b>Cuenta corriente</b></span>
          {asociada && <span>Comprobante asociado: <b>{CBTE[asociada.tipo_cbte]} {nroCbte(asociada.punto_venta, asociada.numero)} del {fd(asociada.fecha)}</b></span>}
        </div>
        <table className="f-items">
          <thead><tr><th>Descripción</th><th className="n">Cantidad</th><th>U. medida</th><th className="n">Precio unit.</th><th className="n">Subtotal</th></tr></thead>
          <tbody>{items.map((i, k) => (
            <tr key={k}><td>{i.descripcion}</td><td className="n">{cant(i.cantidad)}</td><td>{unidad(i.unidad)}</td><td className="n">{pesos(porIva(i.precio_unitario))}</td><td className="n">{pesos(porIva(i.importe))}</td></tr>))}
          </tbody>
        </table>
        <div className="f-totales">
          {discrimina ? <>
            <span>Importe neto gravado: <b>{pesos(f.neto)}</b></span>
            <span>IVA {Number(f.alicuota_iva)} %: <b>{pesos(f.iva)}</b></span>
          </> : <span className="small">IVA contenido (Ley 27.743): <b>{pesos(f.iva)}</b></span>}
          <span className="f-total">Importe total: <b>{pesos(f.total)}</b></span>
        </div>
        <div className="f-pie">
          {qr && <img src={qr} alt="Código QR de ARCA" />}
          <div>
            <b>Comprobante autorizado por ARCA</b>
            <span>CAE Nº: <b>{f.cae}</b></span>
            <span>Fecha de vencimiento del CAE: <b>{fd(f.cae_vto)}</b></span>
          </div>
        </div>
      </div>
    </>
  )
}
