// Factura electrónica de ARCA (ex AFIP): WSAA (ticket de acceso) y WSFEv1 (CAE).
// Certificado y clave privada de Serco en los secretos ARCA_CERT y ARCA_KEY (el texto PEM, o el PEM en base64).
// Ambiente: homologacion (pruebas, los comprobantes no valen) o produccion.
import forge from 'npm:node-forge@1.3.1'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { env } from './comun.ts'

export type Ambiente = 'homologacion' | 'produccion'
const URLS: Record<Ambiente, { wsaa: string; wsfe: string }> = {
  homologacion: { wsaa: 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms', wsfe: 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx' },
  produccion: { wsaa: 'https://wsaa.afip.gov.ar/ws/services/LoginCms', wsfe: 'https://servicios1.afip.gov.ar/wsfev1/service.asmx' },
}
const NS = 'http://ar.gov.afip.dif.FEV1/'

/** Tipos de comprobante */
export const CBTE = { FA: 1, NCA: 3, FB: 6, NCB: 8, FC: 11, NCC: 13 } as const
export const NOMBRE_CBTE: Record<number, string> = { 1: 'Factura A', 3: 'Nota de crédito A', 6: 'Factura B', 8: 'Nota de crédito B', 11: 'Factura C', 13: 'Nota de crédito C' }
/** Condición frente al IVA del receptor (RG 5616) */
export const COND_RECEPTOR: Record<string, number> = { RI: 1, EX: 4, CF: 5, MT: 6 }
/** Alícuotas de IVA */
const ALIC: Record<string, number> = { '0': 3, '10.5': 4, '21': 5, '27': 6, '5': 8, '2.5': 9 }

const pem = (s: string) => (s.trim().startsWith('-----BEGIN') ? s : new TextDecoder().decode(Uint8Array.from(atob(s.trim()), (c) => c.charCodeAt(0))))
const desescapar = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const tag = (xml: string, t: string) => xml.match(new RegExp(`<(?:\\w+:)?${t}>([\\s\\S]*?)</(?:\\w+:)?${t}>`))?.[1]
const tags = (xml: string, t: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${t}>([\\s\\S]*?)</(?:\\w+:)?${t}>`, 'g'))].map((m) => m[1])

export class ErrorArca extends Error {}

async function soap(url: string, accion: string, cuerpo: string, timeoutMs = 45000): Promise<string> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const r = await fetch(url, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: accion }, body: cuerpo })
    const txt = await r.text()
    const falla = tag(txt, 'faultstring')
    if (falla) throw new ErrorArca(desescapar(falla))
    if (!r.ok) throw new ErrorArca(`ARCA respondió ${r.status}`)
    return txt
  } finally { clearTimeout(t) }
}

/** Ticket de acceso (dura 12 horas): se guarda en adm_afip_tokens para no pedirlo en cada factura */
export async function ticket(db: SupabaseClient, amb: Ambiente, servicio = 'wsfe'): Promise<{ token: string; sign: string }> {
  const { data: ta } = await db.from('adm_afip_tokens').select('token, sign, vence').eq('servicio', servicio).eq('ambiente', amb).maybeSingle()
  if (ta && new Date(ta.vence).getTime() - Date.now() > 10 * 60_000) return { token: ta.token, sign: ta.sign }

  const certPem = env('ARCA_CERT'), keyPem = env('ARCA_KEY')
  if (!certPem || !keyPem) throw new ErrorArca('Faltan los secretos ARCA_CERT y ARCA_KEY en Supabase (el certificado y la clave privada de Serco para factura electrónica).')
  let cert: forge.pki.Certificate, key: forge.pki.PrivateKey
  try { cert = forge.pki.certificateFromPem(pem(certPem)); key = forge.pki.privateKeyFromPem(pem(keyPem)) } catch {
    throw new ErrorArca('El certificado o la clave privada de ARCA no se pueden leer: revisá los secretos ARCA_CERT y ARCA_KEY.')
  }
  const ahora = Date.now()
  const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
  const tra = `<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header><uniqueId>${Math.floor(ahora / 1000)}</uniqueId>` +
    `<generationTime>${iso(ahora - 10 * 60_000)}</generationTime><expirationTime>${iso(ahora + 10 * 60_000)}</expirationTime></header><service>${servicio}</service></loginTicketRequest>`
  const p7 = forge.pkcs7.createSignedData()
  p7.content = forge.util.createBuffer(tra, 'utf8')
  p7.addCertificate(cert)
  p7.addSigner({ key, certificate: cert, digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [{ type: forge.pki.oids.contentType, value: forge.pki.oids.data }, { type: forge.pki.oids.messageDigest }, { type: forge.pki.oids.signingTime, value: new Date() as unknown as string }] })
  p7.sign()
  const cms = forge.util.encode64(forge.asn1.toDer(p7.toAsn1()).getBytes())
  let resp: string
  try {
    resp = await soap(URLS[amb].wsaa, '', `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov"><soapenv:Header/><soapenv:Body><wsaa:loginCms><wsaa:in0>${cms}</wsaa:in0></wsaa:loginCms></soapenv:Body></soapenv:Envelope>`)
  } catch (e) {
    const m = (e as Error).message
    if (/ya posee un TA valido/i.test(m)) throw new ErrorArca('ARCA dice que ya hay un ticket de acceso vigente que el sistema no tiene guardado. Esperá unos 10 minutos y volvé a probar.')
    if (/no autorizado|Computador no autorizado|cms\.cert\.untrusted|cert.*expir/i.test(m)) throw new ErrorArca(`ARCA no acepta el certificado: ${m}. Revisá que el certificado sea del ambiente de ${amb} y que esté asociado al servicio "wsfe".`)
    throw e
  }
  const xml = desescapar(tag(resp, 'loginCmsReturn') ?? '')
  const token = tag(xml, 'token'), sign = tag(xml, 'sign'), vence = tag(xml, 'expirationTime')
  if (!token || !sign || !vence) throw new ErrorArca('ARCA no devolvió el ticket de acceso.')
  await db.from('adm_afip_tokens').upsert({ servicio, ambiente: amb, token, sign, vence })
  return { token, sign }
}

const auth = (t: { token: string; sign: string }, cuit: string) => `<ar:Auth><ar:Token>${t.token}</ar:Token><ar:Sign>${t.sign}</ar:Sign><ar:Cuit>${cuit}</ar:Cuit></ar:Auth>`
const sobre = (cuerpo: string) => `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="${NS}"><soap:Body>${cuerpo}</soap:Body></soap:Envelope>`
function errores(xml: string) {
  const e = tags(xml, 'Err').map((x) => `${tag(x, 'Code')}: ${desescapar(tag(x, 'Msg') ?? '')}`)
  return e.length ? e.join(' · ') : null
}

export async function ultimoAutorizado(amb: Ambiente, t: { token: string; sign: string }, cuit: string, ptoVta: number, tipo: number): Promise<number> {
  const x = await soap(URLS[amb].wsfe, NS + 'FECompUltimoAutorizado', sobre(`<ar:FECompUltimoAutorizado>${auth(t, cuit)}<ar:PtoVta>${ptoVta}</ar:PtoVta><ar:CbteTipo>${tipo}</ar:CbteTipo></ar:FECompUltimoAutorizado>`))
  const err = errores(x); if (err) throw new ErrorArca(err)
  return Number(tag(x, 'CbteNro') ?? 0)
}

/** Lo que ARCA tiene registrado de un comprobante (para no perder uno autorizado si se cortó la respuesta) */
export async function consultar(amb: Ambiente, t: { token: string; sign: string }, cuit: string, ptoVta: number, tipo: number, numero: number) {
  const x = await soap(URLS[amb].wsfe, NS + 'FECompConsultar', sobre(`<ar:FECompConsultar>${auth(t, cuit)}<ar:FeCompConsReq><ar:CbteTipo>${tipo}</ar:CbteTipo><ar:CbteNro>${numero}</ar:CbteNro><ar:PtoVta>${ptoVta}</ar:PtoVta></ar:FeCompConsReq></ar:FECompConsultar>`))
  if (errores(x)) return null
  const cae = tag(x, 'CodAutorizacion')
  return cae ? { cae, caeVto: tag(x, 'FchVto') ?? '', total: Number(tag(x, 'ImpTotal') ?? 0), docNro: tag(x, 'DocNro') ?? '' } : null
}

export interface Comprobante {
  tipo: number; ptoVta: number; numero: number; fecha: string /* AAAA-MM-DD */; docTipo: number; docNro: string; condReceptor: number
  neto: number; iva: number; total: number; alicuota: number; servDesde: string; servHasta: string; vtoPago: string
  asociado?: { tipo: number; ptoVta: number; numero: number; cuit: string; fecha: string } | null
}
const f8 = (s: string) => s.replace(/-/g, '')
const m2 = (n: number) => n.toFixed(2)

export async function solicitarCae(amb: Ambiente, t: { token: string; sign: string }, cuit: string, c: Comprobante) {
  const esC = c.tipo === CBTE.FC || c.tipo === CBTE.NCC
  const idAlic = ALIC[String(c.alicuota)]
  if (!esC && !idAlic) throw new ErrorArca(`La alícuota de IVA ${c.alicuota} % no es válida para ARCA.`)
  const det = `<ar:FECAEDetRequest><ar:Concepto>2</ar:Concepto><ar:DocTipo>${c.docTipo}</ar:DocTipo><ar:DocNro>${c.docNro}</ar:DocNro>` +
    `<ar:CbteDesde>${c.numero}</ar:CbteDesde><ar:CbteHasta>${c.numero}</ar:CbteHasta><ar:CbteFch>${f8(c.fecha)}</ar:CbteFch>` +
    `<ar:ImpTotal>${m2(c.total)}</ar:ImpTotal><ar:ImpTotConc>0</ar:ImpTotConc><ar:ImpNeto>${m2(esC ? c.total : c.neto)}</ar:ImpNeto><ar:ImpOpEx>0</ar:ImpOpEx>` +
    `<ar:ImpTrib>0</ar:ImpTrib><ar:ImpIVA>${m2(esC ? 0 : c.iva)}</ar:ImpIVA>` +
    `<ar:FchServDesde>${f8(c.servDesde)}</ar:FchServDesde><ar:FchServHasta>${f8(c.servHasta)}</ar:FchServHasta><ar:FchVtoPago>${f8(c.vtoPago)}</ar:FchVtoPago>` +
    `<ar:MonId>PES</ar:MonId><ar:MonCotiz>1</ar:MonCotiz><ar:CondicionIVAReceptorId>${c.condReceptor}</ar:CondicionIVAReceptorId>` +
    (c.asociado ? `<ar:CbtesAsoc><ar:CbteAsoc><ar:Tipo>${c.asociado.tipo}</ar:Tipo><ar:PtoVta>${c.asociado.ptoVta}</ar:PtoVta><ar:Nro>${c.asociado.numero}</ar:Nro><ar:Cuit>${cuit}</ar:Cuit><ar:CbteFch>${f8(c.asociado.fecha)}</ar:CbteFch></ar:CbteAsoc></ar:CbtesAsoc>` : '') +
    (esC ? '' : `<ar:Iva><ar:AlicIva><ar:Id>${idAlic}</ar:Id><ar:BaseImp>${m2(c.neto)}</ar:BaseImp><ar:Importe>${m2(c.iva)}</ar:Importe></ar:AlicIva></ar:Iva>`) +
    `</ar:FECAEDetRequest>`
  const x = await soap(URLS[amb].wsfe, NS + 'FECAESolicitar', sobre(`<ar:FECAESolicitar>${auth(t, cuit)}<ar:FeCAEReq><ar:FeCabReq><ar:CantReg>1</ar:CantReg>` +
    `<ar:PtoVta>${c.ptoVta}</ar:PtoVta><ar:CbteTipo>${c.tipo}</ar:CbteTipo></ar:FeCabReq><ar:FeDetReq>${det}</ar:FeDetReq></ar:FeCAEReq></ar:FECAESolicitar>`), 60000)
  const resultado = tag(x, 'Resultado')
  const obs = tags(x, 'Obs').map((o) => `${tag(o, 'Code')}: ${desescapar(tag(o, 'Msg') ?? '')}`).join(' · ')
  const err = errores(x)
  return { aprobado: resultado === 'A', cae: tag(x, 'CAE') || null, caeVto: tag(x, 'CAEFchVto') || null, mensajes: [err, obs].filter(Boolean).join(' · ') || null, xml: x }
}

/** Datos del QR que exige ARCA en el comprobante impreso */
export function urlQr(d: { fecha: string; cuit: string; ptoVta: number; tipo: number; numero: number; total: number; docTipo: number; docNro: string; cae: string }) {
  const datos = { ver: 1, fecha: d.fecha, cuit: Number(d.cuit), ptoVta: d.ptoVta, tipoCmp: d.tipo, nroCmp: d.numero, importe: Number(d.total.toFixed(2)),
    moneda: 'PES', ctz: 1, tipoDocRec: d.docTipo, nroDocRec: Number(d.docNro), tipoCodAut: 'E', codAut: Number(d.cae) }
  return 'https://www.afip.gob.ar/fe/qr/?p=' + btoa(JSON.stringify(datos))
}
