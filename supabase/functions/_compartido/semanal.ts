// Foto de la semana: un mail tipo tablero, los viernes a las 17 (y a pedido, como prueba).
// Los números salen de la función resumen_semanal de la base. HTML de mail: tablas y estilos en línea, sin imágenes.
import { enviarMail, env, esc, fd, plantilla } from './comun.ts'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'

interface Totales { manifiestos: number; generadores: number; kgs: number; lts: number; viajes: number; certificados_operador: number; anulados?: number; ingresos_planta?: number }
interface Resumen {
  desde: string; hasta: string; desde_ant: string; hasta_ant: string
  semana: Totales; anterior: Totales
  por_dia: { dia: string; manifiestos: number; kgs: number; lts: number }[]
  corrientes: { codigo: string; descripcion: string | null; kgs: number | null; lts: number | null; residuos: number }[]
  generadores: { nombre: string; kgs: number | null; lts: number | null; dias: number }[]
  en_planta: { manifiestos: number; kgs: number; lts: number }
  etapas: number[]
  certificados_cliente_pendientes: number
  vencimientos: { vencidos: number; por_vencer: number; generadores_vencidos: number; proximos: { tipo: string; nombre: string; documento: string; vto: string; dias: number }[] }
}

const ROJO = '#C0392B', AMBAR = '#C27A0E'
interface Paleta { adornos: string[]; acento: string; acento2: string; sube: string; texto: string; gris: string; linea: string; tarjeta: string; raya: string[] | null }
const NORMAL: Paleta = { adornos: [], acento: '#0B8A22', acento2: '#0B8A22', sube: '#0B8A22', texto: '#1C2B1F', gris: '#5F6F62', linea: '#DDE7DA', tarjeta: '#F3F7F1', raya: null }
const PALETAS: Record<'navidad' | 'anio_nuevo', Paleta> = {
  navidad: { adornos: ['🔔', '🎁', '⭐', '❄️', '🕯️'], acento: '#B3122E', acento2: '#1E7B34', sube: '#1E7B34', texto: '#2A1A14', gris: '#6E5A50', linea: '#EAD9C6', tarjeta: '#FFF8EE', raya: ['#C8102E', '#FFFFFF', '#1E7B34', '#FFFFFF'] },
  anio_nuevo: { adornos: ['✨', '🥂', '🎆', '⭐', '🎉'], acento: '#14213D', acento2: '#C9A227', sube: '#1E7B34', texto: '#14213D', gris: '#5B6478', linea: '#E3DCC8', tarjeta: '#FBF7EC', raya: ['#C9A227', '#14213D', '#FFFFFF'] },
}
let P: Paleta = NORMAL
const nf = (n: number, d = 0) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: d, minimumFractionDigits: d }).format(Number(n) || 0)
const ton = (kgs: number) => nf(Number(kgs) / 1000, Number(kgs) < 100_000 ? 1 : 0)
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const DIAS_LARGO = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const diaLargo = (s: string) => DIAS_LARGO[new Date(s + 'T12:00:00Z').getUTCDay()]
const diaCorto = (s: string) => `${DIAS[new Date(s + 'T12:00:00Z').getUTCDay()]} ${s.slice(8, 10)}/${s.slice(5, 7)}`
const ddmm = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`
const TIPOS: Record<string, string> = { camion: 'Camión', chofer: 'Chofer', transportista: 'Transportista', planta: 'Planta', operador: 'Operador' }

/** "▲ 21 % más que la semana anterior (29)": siempre con palabras, no solo con el color */
function comparar(actual: number, antes: number, fmt: (n: number) => string) {
  if (!antes && !actual) return `<span style="color:${P.gris}">Igual que la semana anterior</span>`
  if (!antes) return `<span style="color:${P.sube}">▲ La semana anterior: 0</span>`
  const p = Math.round(((actual - antes) / antes) * 100)
  if (p === 0) return `<span style="color:${P.gris}">Igual que la semana anterior (${fmt(antes)})</span>`
  return p > 0
    ? `<span style="color:${P.sube}">▲ ${p} % más que la semana anterior (${fmt(antes)})</span>`
    : `<span style="color:${AMBAR}">▼ ${-p} % menos que la semana anterior (${fmt(antes)})</span>`
}

function tarjeta(valor: string, etiqueta: string, extra: string, i = 0) {
  return `<td width="50%" valign="top" style="padding:6px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${P.tarjeta};border:1px solid ${P.linea};${P.raya ? `border-top:4px solid ${i % 2 ? P.acento2 : P.acento};` : ''}border-radius:10px">
    <tr><td style="padding:14px 16px">
      <div style="font-size:30px;font-weight:bold;color:${P.raya ? P.acento : P.texto};line-height:1.1">${valor}</div>
      <div style="font-size:13px;color:${P.texto};margin-top:4px">${etiqueta}</div>
      <div style="font-size:12px;margin-top:6px">${extra}</div>
    </td></tr></table></td>`
}

/** Raya de colores (como un bastón de caramelo): celdas de tabla, se ve en cualquier cliente de correo */
const raya = (colores: string[], n = 40, alto = 5) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${Array.from({ length: n }, (_, i) => `<td style="background:${colores[i % colores.length]};height:${alto}px;font-size:0;line-height:0">&nbsp;</td>`).join('')}</tr></table>`
let nTitulo = 0
const titulo = (t: string) => P.raya
  ? `<h2 style="font-size:17px;color:${P.acento};margin:28px 0 4px;font-family:Georgia,'Times New Roman',serif">${P.adornos[nTitulo++ % P.adornos.length]} ${t}</h2><div style="width:220px;margin:0 0 10px">${raya(P.raya, 22, 4)}</div>`
  : titulo0(t)
const titulo0 = (t: string) => `<h2 style="font-size:16px;color:${P.texto};margin:26px 0 8px;padding-bottom:6px;border-bottom:2px solid ${P.sube}">${t}</h2>`
const th = (t: string, der = false) => `<th style="padding:6px 8px;font-size:12px;color:${P.gris};font-weight:normal;text-align:${der ? 'right' : 'left'}">${t}</th>`
const td = (t: string, der = false, extra = '') => `<td style="padding:6px 8px;border-bottom:1px solid ${P.linea};font-size:13px;text-align:${der ? 'right' : 'left'};${extra}">${t}</td>`
const corto = (t: string, n = 70) => (t.length <= n ? t : t.slice(0, t.lastIndexOf(' ', n) > 30 ? t.lastIndexOf(' ', n) : n) + '…')
const cant = (kgs: number | null, lts: number | null) => [kgs ? `${ton(kgs)} t` : '', lts ? `${nf(lts)} L` : ''].filter(Boolean).join(' · ') || '—'

/** Fiestas: la foto cambia de cara sola según la fecha que informa (del 21 al 26/12 Navidad; del 27/12 al 03/01 Año Nuevo).
 *  Solo cambia el diseño (colores, luces, bastón de caramelo): sin mensajes de saludo. Las imágenes están en web/public/mail. */
export type Tema = 'navidad' | 'anio_nuevo' | null
export function temaDe(hasta: string): Tema {
  const m = Number(hasta.slice(5, 7)), d = Number(hasta.slice(8, 10))
  if (m === 12 && d >= 21 && d <= 26) return 'navidad'
  if ((m === 12 && d >= 27) || (m === 1 && d <= 3)) return 'anio_nuevo'
  return null
}

export function htmlSemanal(r: Resumen) {
  const tema = temaDe(r.hasta)
  P = tema ? PALETAS[tema] : NORMAL
  nTitulo = 0
  const s = r.semana, a = r.anterior
  const app = env('APP_URL', 'https://sercosa.netlify.app')
  const maxDia = Math.max(1, ...r.por_dia.map((d) => d.manifiestos))

  const kpis = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px -6px 0">
    <tr>${tarjeta(nf(s.manifiestos), 'manifiestos emitidos', comparar(s.manifiestos, a.manifiestos, (n) => nf(n)), 0)}
        ${tarjeta(`${ton(s.kgs)} t`, `de residuos retirados${s.lts ? ` · y ${nf(s.lts)} litros` : ''}`, comparar(s.kgs, a.kgs, (n) => `${ton(n)} t`), 1)}</tr>
    <tr>${tarjeta(nf(s.generadores), 'clientes atendidos', comparar(s.generadores, a.generadores, (n) => nf(n)), 1)}
        ${tarjeta(nf(s.viajes), 'viajes a disposición final (Manifiesto Nación)', comparar(s.viajes, a.viajes, (n) => nf(n)), 0)}</tr></table>`

  const porDia = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    ${r.por_dia.map((d, i) => {
      const w = Math.round((d.manifiestos / maxDia) * 100)
      return `<tr><td width="70" style="padding:4px 8px 4px 0;font-size:13px;color:${P.texto};white-space:nowrap">${diaCorto(d.dia)}</td>
        <td style="padding:4px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          ${w > 0 ? `<td width="${w}%" style="background:${i % 2 ? P.acento2 : P.acento};height:18px;border-radius:4px;font-size:0;line-height:0">&nbsp;</td>` : ''}
          <td style="font-size:0;line-height:0">&nbsp;</td></tr></table></td>
        <td width="150" style="padding:4px 0 4px 10px;font-size:13px;color:${P.texto};white-space:nowrap"><b>${d.manifiestos}</b> <span style="color:${P.gris}">· ${cant(d.kgs, d.lts)}</span></td></tr>`
    }).join('')}</table>`

  const corrientes = r.corrientes.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
    <tr>${th('Corriente')}${th('Cantidad', true)}${th('Residuos', true)}</tr>
    ${r.corrientes.map((c) => `<tr>${td(`<b>${esc(c.codigo)}</b><br><span style="color:${P.gris};font-size:12px">${esc(corto((c.descripcion ?? '').toLowerCase()))}</span>`)}${td(cant(c.kgs, c.lts), true, 'white-space:nowrap')}${td(String(c.residuos), true)}</tr>`).join('')}</table>`
    : `<p style="color:${P.gris};font-size:13px">No hubo retiros en la semana.</p>`

  const clientes = r.generadores.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
    <tr>${th('Cliente')}${th('Cantidad', true)}${th('Días con retiro', true)}</tr>
    ${r.generadores.map((g) => `<tr>${td(esc(g.nombre))}${td(cant(g.kgs, g.lts), true, 'white-space:nowrap')}${td(String(g.dias), true)}</tr>`).join('')}</table>` : ''

  const [iniciados, enPlanta, enTransito] = r.etapas
  const paso = (n: number, t: string, sub: string, alerta = false) => `<td width="33%" valign="top" style="padding:6px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${P.linea};border-top:4px solid ${alerta ? AMBAR : P.acento2};border-radius:8px">
    <tr><td style="padding:10px 12px"><div style="font-size:24px;font-weight:bold;color:${P.texto}">${nf(n)}</div>
    <div style="font-size:13px;color:${P.texto}">${t}</div><div style="font-size:12px;color:${P.gris};margin-top:3px">${sub}</div></td></tr></table></td>`
  const circuito = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -6px">
    <tr>${paso(iniciados, 'emitidos sin ingreso a planta', 'paso 1 → 2')}
        ${paso(enPlanta, 'en planta', `${cant(r.en_planta.kgs, r.en_planta.lts)} esperando viaje`)}
        ${paso(enTransito, 'en viaje', 'esperando el certificado del operador')}</tr></table>
    <p style="font-size:13px;color:${P.texto};margin:10px 0 0">En la semana: <b>${nf(s.ingresos_planta ?? 0)}</b> ingresos a planta ·
      <b>${nf(s.certificados_operador)}</b> certificados del operador recibidos${s.anulados ? ` · <b>${nf(s.anulados)}</b> manifiestos anulados` : ''}.</p>
    <p style="font-size:13px;color:${r.certificados_cliente_pendientes ? AMBAR : P.texto};margin:6px 0 0">${r.certificados_cliente_pendientes
      ? `<b>${nf(r.certificados_cliente_pendientes)}</b> certificados al cliente por emitir (últimos 6 meses).`
      : 'No hay certificados al cliente por emitir.'}</p>`

  const v = r.vencimientos
  const vencimientos = `<p style="font-size:13px;color:${P.texto};margin:0 0 8px">
      <b style="color:${v.vencidos ? ROJO : P.texto}">${nf(v.vencidos)}</b> con documentos vencidos (camiones, choferes, transportistas, plantas y operadores) ·
      <b style="color:${v.por_vencer ? AMBAR : P.texto}">${nf(v.por_vencer)}</b> por vencer ·
      <b>${nf(v.generadores_vencidos)}</b> clientes con la habilitación vencida.</p>
    ${v.proximos.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
      <tr>${th('Próximos a vencer')}${th('Documento')}${th('Vence', true)}</tr>
      ${v.proximos.map((x) => `<tr>${td(`${TIPOS[x.tipo] ?? x.tipo} <b>${esc(x.nombre)}</b>`)}${td(esc(x.documento))}${td(`${fd(x.vto)}<br><span style="color:${x.dias <= 15 ? ROJO : AMBAR};font-size:12px">en ${x.dias} días</span>`, true, 'white-space:nowrap')}</tr>`).join('')}</table>` : ''}`

  const rango = `Del lunes ${ddmm(r.desde)} al ${diaLargo(r.hasta)} ${ddmm(r.hasta)}, comparado con la semana anterior (${ddmm(r.desde_ant)} al ${ddmm(r.hasta_ant)}).`
  const cuerpo = `${tema ? '' : `<p style="margin:0 0 4px;color:${P.gris};font-size:13px">${rango}</p>`}
    ${kpis}
    ${titulo('Manifiestos por día')}${porDia}
    ${titulo('Qué se retiró')}${corrientes}
    ${clientes ? titulo('Clientes con más retiros') + clientes : ''}
    ${titulo('Cómo quedó el circuito')}${circuito}
    ${titulo('Vencimientos')}${vencimientos}
    <p style="margin:24px 0 4px"><a href="${app}/" style="display:inline-block;background:${P.acento};color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:999px;font-weight:bold;font-size:14px;${P.raya ? `border:2px solid ${P.acento2};` : ''}">Abrir el tablero</a></p>
    ${tema === 'navidad' ? `<p style="margin:18px 0 0;font-size:13px;color:${P.gris};text-align:center">🎄 Próxima foto: jueves 31/12 a las 17.</p>` : ''}
    ${tema === 'anio_nuevo' ? `<p style="margin:18px 0 0;font-size:13px;color:${P.gris};text-align:center">Próxima foto: viernes 08/01 a las 17.</p>` : ''}`
  return tema ? envolturaFiestas(tema, rango, cuerpo) : plantilla('Foto de la semana', cuerpo)
}

/** Mail entero con la cara de las fiestas: guirnalda de luces arriba, bastón de caramelo, colores de la fecha */
function envolturaFiestas(tema: 'navidad' | 'anio_nuevo', rango: string, cuerpo: string) {
  const app = env('APP_URL', 'https://sercosa.netlify.app')
  const nav = tema === 'navidad'
  const cab = nav ? '#7E1328' : '#14213D', claro = nav ? '#FFF4E0' : '#F2D98A', sub = nav ? '#F6D6DC' : '#C9D3EC', fondo = nav ? '#F4ECE2' : '#EEF0F5'
  const img = `${app}/mail/${nav ? 'luces-navidad' : 'luces-anio'}.png`
  return `<!doctype html><html lang="es"><body style="margin:0;background:${fondo};font-family:Arial,Helvetica,sans-serif;color:${P.texto}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid ${P.linea};border-radius:12px;overflow:hidden">
<tr><td style="background:${cab};padding:0;line-height:0;font-size:0"><img src="${img}" width="600" height="85" alt="" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>
<tr><td style="background:${cab};padding:2px 24px 18px">
  <div style="font-size:11px;letter-spacing:3px;color:${claro};font-weight:bold">SERCO AMBIENTAL</div>
  <div style="font-family:Georgia,'Times New Roman',serif;font-size:30px;font-weight:bold;color:#FFFFFF;line-height:1.2;margin-top:4px">Foto de la semana ${nav ? '🎄' : '✨'}</div>
  <div style="font-size:13px;color:${sub};margin-top:6px">${rango}</div>
</td></tr>
<tr><td style="padding:0;line-height:0;font-size:0">${raya(P.raya!, 60, 6)}</td></tr>
<tr><td style="padding:16px 24px 22px">${cuerpo}</td></tr>
<tr><td style="padding:0;line-height:0;font-size:0">${raya(P.raya!, 60, 6)}</td></tr>
<tr><td style="background:${cab};padding:14px 24px;color:${sub};font-size:12px">Mail automático del sistema de gestión de residuos de Serco Ambiental S.A. No hace falta responder.</td></tr>
</table></td></tr></table></body></html>`
}

/** Arma y manda la foto. prueba = mail del admin que la pidió: va solo a él, con "Prueba" en el asunto. */
export async function fotoSemanal(db: SupabaseClient, prueba?: string | null) {
  let para: string[]
  if (prueba) para = [prueba]
  else {
    const { data: prm } = await db.from('parametros').select('valor').eq('clave', 'mails_resumen_semanal').maybeSingle()
    para = String(prm?.valor ?? '').split(/[;,\s]+/).filter((x) => x.includes('@'))
    if (!para.length) return { semanal: 'sin destinatarios: cargar el parámetro mails_resumen_semanal' }
  }
  const { data, error } = await db.rpc('resumen_semanal')
  if (error) throw new Error(/resumen_semanal/.test(error.message) ? 'Falta correr en Supabase la actualización 2026-12-07-resumen-semanal.sql.' : error.message)
  const r = data as Resumen
  const tema = temaDe(r.hasta)
  const adorno = tema === 'navidad' ? '🎄 ' : tema === 'anio_nuevo' ? '🥂 ' : ''
  const asunto = `${prueba ? 'Prueba · ' : ''}${adorno}Foto de la semana · ${ddmm(r.desde)} al ${ddmm(r.hasta)}: ${nf(r.semana.manifiestos)} manifiestos, ${ton(r.semana.kgs)} t`
  const ok = await enviarMail(db, prueba ? 'semanal_prueba' : 'semanal', para, asunto, htmlSemanal(r))
  return { semanal: ok ? `enviado a ${para.join(', ')}` : 'falló el envío', ok }
}
