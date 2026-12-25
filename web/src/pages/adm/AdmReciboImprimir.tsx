import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { CBTE, CONDICION_IVA, cuitF, fd, nroCbte, pesos } from './comun'
import { MEDIOS_COBRO, RETENCIONES } from './AdmCuentaCliente'
import { nroRecibo } from './AdmCobranzas'

interface Recibo { id: number; generador_id: number; fecha: string; punto_venta: number; numero: number; total: number; ambiente: string; notas: string | null; anulado: boolean; anulado_motivo: string | null }
interface Gen { nombre: string; cuit: string | null; direccion: string | null; ciudad: string | null; condicion_iva: string | null }

const UNI = ['', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve',
  'veinte', 'veintiún', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve']
const DEC = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa']
const CEN = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos']
function hasta999(n: number): string {
  if (n === 100) return 'cien'
  const c = Math.floor(n / 100), r = n % 100
  const d = r < 30 ? UNI[r] : DEC[Math.floor(r / 10)] + (r % 10 ? ' y ' + UNI[r % 10] : '')
  return [CEN[c], d].filter(Boolean).join(' ')
}
/** 1234567,89 → "un millón doscientos treinta y cuatro mil quinientos sesenta y siete con 89/100" */
export function enLetras(importe: number) {
  const entero = Math.floor(importe + 1e-9), cent = Math.round((importe - entero) * 100)
  const partes: string[] = []
  const mill = Math.floor(entero / 1e6), miles = Math.floor((entero % 1e6) / 1000), resto = entero % 1000
  if (mill) partes.push(mill === 1 ? 'un millón' : `${mill >= 1000 ? `${hasta999(Math.floor(mill / 1000))} mil ${hasta999(mill % 1000)}`.trim() : hasta999(mill)} millones`)
  if (miles) partes.push(miles === 1 ? 'mil' : `${hasta999(miles)} mil`)
  if (resto) partes.push(hasta999(resto))
  return `${partes.join(' ') || 'cero'} con ${String(cent).padStart(2, '0')}/100`
}

// Recibo impreso (A4). Lo usan administración y el portal del cliente.
export default function AdmReciboImprimir({ volver = '/administracion/cobranzas' }: { volver?: string }) {
  const { id } = useParams()
  const [r, setR] = useState<Recibo | null | undefined>(undefined)
  const [g, setG] = useState<Gen | null>(null)
  const [valores, setValores] = useState<{ medio: string; banco: string | null; referencia: string | null; fecha_pago: string | null; importe: number }[]>([])
  const [rets, setRets] = useState<{ tipo: string; jurisdiccion: string | null; certificado: string | null; importe: number }[]>([])
  const [imput, setImput] = useState<{ importe: number; adm_facturas: { tipo_cbte: number; punto_venta: number; numero: number; fecha: string } | null }[]>([])
  const [emisor, setEmisor] = useState<Record<string, string>>({})

  useEffect(() => {
    const n = Number(id)
    supabase.from('adm_cobros').select('*').eq('id', n).maybeSingle().then(({ data }) => {
      setR(data as Recibo | null)
      if (data) supabase.from('generadores').select('nombre, cuit, direccion, ciudad, condicion_iva').eq('id', data.generador_id).maybeSingle().then(({ data: x }) => setG(x as Gen | null))
    })
    supabase.from('adm_cobro_valores').select('medio, banco, referencia, fecha_pago, importe').eq('cobro_id', n).order('id').then(({ data }) => setValores(data ?? []))
    supabase.from('adm_cobro_retenciones').select('tipo, jurisdiccion, certificado, importe').eq('cobro_id', n).order('id').then(({ data }) => setRets(data ?? []))
    supabase.from('adm_cobro_facturas').select('importe, adm_facturas(tipo_cbte, punto_venta, numero, fecha)').eq('cobro_id', n)
      .then(({ data }) => setImput((data ?? []) as unknown as typeof imput))
    supabase.from('parametros').select('clave, valor').like('clave', 'fact_%').then(({ data }) => setEmisor(Object.fromEntries((data ?? []).map((p) => [p.clave, String(p.valor ?? '')]))))
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { document.body.classList.add('modo-factura'); return () => document.body.classList.remove('modo-factura') }, [])
  if (r === undefined) return <p className="cargando" style={{ padding: 28 }}>Cargando…</p>
  if (r === null) return <p style={{ padding: 28 }}>No existe ese recibo. <Link to={volver}>Volver</Link></p>
  const imputado = imput.reduce((a, x) => a + Number(x.importe), 0)
  const totRet = rets.reduce((a, x) => a + Number(x.importe), 0)

  return (
    <>
      <div className="no-imprimir barra-factura">
        <Link to={volver}>← Volver</Link>
        <button className="pri" onClick={() => window.print()}>Imprimir o guardar en PDF</button>
        {r.ambiente !== 'produccion' && <span className="ambiente-prueba">Recibo de prueba (facturación en homologación)</span>}
      </div>
      <div className="factura recibo">
        {r.anulado && <div className="marca-prueba">ANULADO</div>}
        {!r.anulado && r.ambiente !== 'produccion' && <div className="marca-prueba">PRUEBA</div>}
        <div className="f-cab">
          <div className="f-emisor">
            <img src="/serco-logo.png" alt="" />
            <b>{emisor.fact_razon_social || 'SERCO AMBIENTAL S.A.'}</b>
            <span>{emisor.fact_domicilio}</span>
            <span>{CONDICION_IVA[emisor.fact_condicion_iva || 'RI'] ?? 'Responsable inscripto'}</span>
          </div>
          <div className="f-letra"><b>X</b><span>NO VÁLIDO COMO FACTURA</span></div>
          <div className="f-datos">
            <b className="f-titulo">RECIBO</b>
            <span>Nº <b>{nroRecibo(r.punto_venta, r.numero)}</b></span>
            <span>Fecha: <b>{fd(r.fecha)}</b></span>
            <span>CUIT: {cuitF(emisor.fact_cuit)}</span>
            <span>Ingresos brutos: {emisor.fact_iibb || '—'}</span>
            <span>Inicio de actividades: {fd(emisor.fact_inicio_actividades || null)}</span>
          </div>
        </div>
        <div className="f-cliente">
          <span>Recibimos de: <b>{g?.nombre}</b></span>
          <span>CUIT: <b>{cuitF(g?.cuit)}</b></span>
          <span>Domicilio: <b>{[g?.direccion, g?.ciudad].filter(Boolean).join(', ') || '—'}</b></span>
          <span>Condición frente al IVA: <b>{CONDICION_IVA[g?.condicion_iva ?? 'RI']}</b></span>
        </div>
        <p className="recibo-suma">La suma de <b>pesos {enLetras(Number(r.total))}</b> ({pesos(r.total)}), en concepto de pago de los comprobantes que se detallan.</p>

        <table className="f-items">
          <thead><tr><th>Valores recibidos</th><th>Banco</th><th>Número</th><th>Fecha de cobro</th><th className="n">Importe</th></tr></thead>
          <tbody>{valores.map((v, k) => (
            <tr key={k}><td>{MEDIOS_COBRO[v.medio] ?? v.medio}</td><td>{v.banco ?? ''}</td><td>{v.referencia ?? ''}</td><td>{fd(v.fecha_pago)}</td><td className="n">{pesos(v.importe)}</td></tr>))}
            {rets.map((x, k) => (
              <tr key={`r${k}`}><td>Retención {RETENCIONES[x.tipo] ?? x.tipo}{x.jurisdiccion ? ` (${x.jurisdiccion})` : ''}</td><td></td><td>{x.certificado ? `Cert. ${x.certificado}` : ''}</td><td></td><td className="n">{pesos(x.importe)}</td></tr>))}
          </tbody>
        </table>
        {imput.length > 0 && (
          <table className="f-items">
            <thead><tr><th>Comprobantes que cancela</th><th>Fecha</th><th className="n">Importe</th></tr></thead>
            <tbody>{imput.map((x, k) => (
              <tr key={k}><td>{x.adm_facturas ? `${CBTE[x.adm_facturas.tipo_cbte]} ${nroCbte(x.adm_facturas.punto_venta, x.adm_facturas.numero)}` : '—'}</td><td>{fd(x.adm_facturas?.fecha)}</td><td className="n">{pesos(x.importe)}</td></tr>))}
            </tbody>
          </table>)}
        <div className="f-totales">
          {totRet > 0 && <span>Retenciones: <b>{pesos(totRet)}</b></span>}
          {Number(r.total) - imputado > 0.005 && <span>A cuenta: <b>{pesos(Number(r.total) - imputado)}</b></span>}
          <span className="f-total">Total recibido: <b>{pesos(r.total)}</b></span>
        </div>
        {r.notas && <p className="small">{r.notas}</p>}
        {r.anulado && <p className="small"><b>Anulado:</b> {r.anulado_motivo}</p>}
        <p className="small muted">Los cheques se reciben salvo buen cobro.</p>
        <div className="recibo-firma"><span>Firma y aclaración</span></div>
      </div>
    </>
  )
}
