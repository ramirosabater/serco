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

const VERDE = '#0B8A22', TEXTO = '#1C2B1F', GRIS = '#5F6F62', LINEA = '#DDE7DA', FONDO = '#F3F7F1', ROJO = '#C0392B', AMBAR = '#C27A0E'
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
  if (!antes && !actual) return `<span style="color:${GRIS}">Igual que la semana anterior</span>`
  if (!antes) return `<span style="color:${VERDE}">▲ La semana anterior: 0</span>`
  const p = Math.round(((actual - antes) / antes) * 100)
  if (p === 0) return `<span style="color:${GRIS}">Igual que la semana anterior (${fmt(antes)})</span>`
  return p > 0
    ? `<span style="color:${VERDE}">▲ ${p} % más que la semana anterior (${fmt(antes)})</span>`
    : `<span style="color:${AMBAR}">▼ ${-p} % menos que la semana anterior (${fmt(antes)})</span>`
}

function tarjeta(valor: string, etiqueta: string, extra: string) {
  return `<td width="50%" valign="top" style="padding:6px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${FONDO};border:1px solid ${LINEA};border-radius:10px">
    <tr><td style="padding:14px 16px">
      <div style="font-size:30px;font-weight:bold;color:${TEXTO};line-height:1.1">${valor}</div>
      <div style="font-size:13px;color:${TEXTO};margin-top:4px">${etiqueta}</div>
      <div style="font-size:12px;margin-top:6px">${extra}</div>
    </td></tr></table></td>`
}

const titulo = (t: string) => `<h2 style="font-size:16px;color:${TEXTO};margin:26px 0 8px;padding-bottom:6px;border-bottom:2px solid ${VERDE}">${t}</h2>`
const th = (t: string, der = false) => `<th style="padding:6px 8px;font-size:12px;color:${GRIS};font-weight:normal;text-align:${der ? 'right' : 'left'}">${t}</th>`
const td = (t: string, der = false, extra = '') => `<td style="padding:6px 8px;border-bottom:1px solid ${LINEA};font-size:13px;text-align:${der ? 'right' : 'left'};${extra}">${t}</td>`
const corto = (t: string, n = 70) => (t.length <= n ? t : t.slice(0, t.lastIndexOf(' ', n) > 30 ? t.lastIndexOf(' ', n) : n) + '…')
const cant = (kgs: number | null, lts: number | null) => [kgs ? `${ton(kgs)} t` : '', lts ? `${nf(lts)} L` : ''].filter(Boolean).join(' · ') || '—'

export function htmlSemanal(r: Resumen) {
  const s = r.semana, a = r.anterior
  const app = env('APP_URL', 'https://sercosa.netlify.app')
  const maxDia = Math.max(1, ...r.por_dia.map((d) => d.manifiestos))

  const kpis = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px -6px 0">
    <tr>${tarjeta(nf(s.manifiestos), 'manifiestos emitidos', comparar(s.manifiestos, a.manifiestos, (n) => nf(n)))}
        ${tarjeta(`${ton(s.kgs)} t`, `de residuos retirados${s.lts ? ` · y ${nf(s.lts)} litros` : ''}`, comparar(s.kgs, a.kgs, (n) => `${ton(n)} t`))}</tr>
    <tr>${tarjeta(nf(s.generadores), 'clientes atendidos', comparar(s.generadores, a.generadores, (n) => nf(n)))}
        ${tarjeta(nf(s.viajes), 'viajes a disposición final (Manifiesto Nación)', comparar(s.viajes, a.viajes, (n) => nf(n)))}</tr></table>`

  const porDia = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    ${r.por_dia.map((d) => {
      const w = Math.round((d.manifiestos / maxDia) * 100)
      return `<tr><td width="70" style="padding:4px 8px 4px 0;font-size:13px;color:${TEXTO};white-space:nowrap">${diaCorto(d.dia)}</td>
        <td style="padding:4px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          ${w > 0 ? `<td width="${w}%" style="background:${VERDE};height:18px;border-radius:4px;font-size:0;line-height:0">&nbsp;</td>` : ''}
          <td style="font-size:0;line-height:0">&nbsp;</td></tr></table></td>
        <td width="150" style="padding:4px 0 4px 10px;font-size:13px;color:${TEXTO};white-space:nowrap"><b>${d.manifiestos}</b> <span style="color:${GRIS}">· ${cant(d.kgs, d.lts)}</span></td></tr>`
    }).join('')}</table>`

  const corrientes = r.corrientes.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
    <tr>${th('Corriente')}${th('Cantidad', true)}${th('Residuos', true)}</tr>
    ${r.corrientes.map((c) => `<tr>${td(`<b>${esc(c.codigo)}</b><br><span style="color:${GRIS};font-size:12px">${esc(corto((c.descripcion ?? '').toLowerCase()))}</span>`)}${td(cant(c.kgs, c.lts), true, 'white-space:nowrap')}${td(String(c.residuos), true)}</tr>`).join('')}</table>`
    : `<p style="color:${GRIS};font-size:13px">No hubo retiros en la semana.</p>`

  const clientes = r.generadores.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
    <tr>${th('Cliente')}${th('Cantidad', true)}${th('Días con retiro', true)}</tr>
    ${r.generadores.map((g) => `<tr>${td(esc(g.nombre))}${td(cant(g.kgs, g.lts), true, 'white-space:nowrap')}${td(String(g.dias), true)}</tr>`).join('')}</table>` : ''

  const [iniciados, enPlanta, enTransito] = r.etapas
  const paso = (n: number, t: string, sub: string, alerta = false) => `<td width="33%" valign="top" style="padding:6px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINEA};border-top:4px solid ${alerta ? AMBAR : VERDE};border-radius:8px">
    <tr><td style="padding:10px 12px"><div style="font-size:24px;font-weight:bold;color:${TEXTO}">${nf(n)}</div>
    <div style="font-size:13px;color:${TEXTO}">${t}</div><div style="font-size:12px;color:${GRIS};margin-top:3px">${sub}</div></td></tr></table></td>`
  const circuito = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -6px">
    <tr>${paso(iniciados, 'emitidos sin ingreso a planta', 'paso 1 → 2')}
        ${paso(enPlanta, 'en planta', `${cant(r.en_planta.kgs, r.en_planta.lts)} esperando viaje`)}
        ${paso(enTransito, 'en viaje', 'esperando el certificado del operador')}</tr></table>
    <p style="font-size:13px;color:${TEXTO};margin:10px 0 0">En la semana: <b>${nf(s.ingresos_planta ?? 0)}</b> ingresos a planta ·
      <b>${nf(s.certificados_operador)}</b> certificados del operador recibidos${s.anulados ? ` · <b>${nf(s.anulados)}</b> manifiestos anulados` : ''}.</p>
    <p style="font-size:13px;color:${r.certificados_cliente_pendientes ? AMBAR : TEXTO};margin:6px 0 0">${r.certificados_cliente_pendientes
      ? `<b>${nf(r.certificados_cliente_pendientes)}</b> certificados al cliente por emitir (últimos 6 meses).`
      : 'No hay certificados al cliente por emitir.'}</p>`

  const v = r.vencimientos
  const vencimientos = `<p style="font-size:13px;color:${TEXTO};margin:0 0 8px">
      <b style="color:${v.vencidos ? ROJO : TEXTO}">${nf(v.vencidos)}</b> con documentos vencidos (camiones, choferes, transportistas, plantas y operadores) ·
      <b style="color:${v.por_vencer ? AMBAR : TEXTO}">${nf(v.por_vencer)}</b> por vencer ·
      <b>${nf(v.generadores_vencidos)}</b> clientes con la habilitación vencida.</p>
    ${v.proximos.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
      <tr>${th('Próximos a vencer')}${th('Documento')}${th('Vence', true)}</tr>
      ${v.proximos.map((x) => `<tr>${td(`${TIPOS[x.tipo] ?? x.tipo} <b>${esc(x.nombre)}</b>`)}${td(esc(x.documento))}${td(`${fd(x.vto)}<br><span style="color:${x.dias <= 15 ? ROJO : AMBAR};font-size:12px">en ${x.dias} días</span>`, true, 'white-space:nowrap')}</tr>`).join('')}</table>` : ''}`

  const cuerpo = `<p style="margin:0 0 4px;color:${GRIS};font-size:13px">Del lunes ${ddmm(r.desde)} al ${diaLargo(r.hasta)} ${ddmm(r.hasta)}, comparado con la semana anterior (${ddmm(r.desde_ant)} al ${ddmm(r.hasta_ant)}).</p>
    ${kpis}
    ${titulo('Manifiestos por día')}${porDia}
    ${titulo('Qué se retiró')}${corrientes}
    ${clientes ? titulo('Clientes con más retiros') + clientes : ''}
    ${titulo('Cómo quedó el circuito')}${circuito}
    ${titulo('Vencimientos')}${vencimientos}
    <p style="margin:24px 0 4px"><a href="${app}/" style="display:inline-block;background:${VERDE};color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:999px;font-weight:bold;font-size:14px">Abrir el tablero</a></p>`
  return cuerpo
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
  const asunto = `${prueba ? 'Prueba · ' : ''}Foto de la semana · ${ddmm(r.desde)} al ${ddmm(r.hasta)}: ${nf(r.semana.manifiestos)} manifiestos, ${ton(r.semana.kgs)} t`
  const ok = await enviarMail(db, prueba ? 'semanal_prueba' : 'semanal', para, asunto, plantilla(`Foto de la semana`, htmlSemanal(r)))
  return { semanal: ok ? `enviado a ${para.join(', ')}` : 'falló el envío', ok }
}
