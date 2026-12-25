// Función "retiros": los mails de la programación de retiros.
//  · avisar_pedido {id}: un cliente pidió un retiro desde el portal → aviso a Serco (parámetro mails_pedidos_retiro).
//    La llama el portal apenas se carga el pedido; solo el cliente de ese pedido (o alguien de Serco).
//  · confirmar {id}: Serco le confirma al cliente la fecha del retiro programado (a su mail de Altas → Generadores).
import { admin, cors, enviarMail, env, esc, faltaMail, fd, json, plantilla, quienLlama } from '../_compartido/comun.ts'

const FRANJA: Record<string, string> = { manana: 'por la mañana', tarde: 'por la tarde', todo_el_dia: '' }
const mails = (s: unknown) => String(s ?? '').split(/[;,\s]+/).filter((x) => x.includes('@'))

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const quien = await quienLlama(req)
  if (!quien || quien.tipo !== 'usuario') return json({ error: 'No autorizado' }, 401)
  const p = await req.json().catch(() => ({})) as { accion?: string; id?: number }
  const db = admin()
  const { data: r } = await db.from('retiros_vista').select('*').eq('id', Number(p.id)).maybeSingle()
  if (!r) return json({ error: 'No existe el retiro.' }, 404)
  const { data: yo } = await db.from('perfiles').select('rol, nombre').eq('id', quien.id).maybeSingle()
  const interno = ['admin', 'operador'].includes(yo?.rol ?? '')
  if (!interno) {
    const { data: suyo } = await db.from('perfil_generadores').select('generador_id').eq('perfil_id', quien.id).eq('generador_id', r.generador_id).maybeSingle()
    if (p.accion !== 'avisar_pedido' || !suyo) return json({ error: 'No autorizado' }, 403)
  }
  if (faltaMail()) return json({ error: faltaMail() }, 400)

  const ids = (r.previstos ?? []).map((x: { corriente_id: number }) => x.corriente_id)
  const { data: cs } = ids.length ? await db.from('corrientes').select('id, codigo, descripcion').in('id', ids) : { data: [] }
  const residuos = (r.previstos ?? []).map((x: { corriente_id: number; cantidad?: number; um?: string }) => {
    const c = (cs ?? []).find((y) => y.id === x.corriente_id)
    return `${c?.codigo ?? ''} ${esc((c?.descripcion ?? '').slice(0, 60))}${x.cantidad ? ` · ${x.cantidad} ${x.um === 'LTS' ? 'l' : x.um === 'KGS' ? 'kg' : esc(x.um ?? '')}` : ''}`
  })
  const fila = (a: string, b: string | null | undefined) => b ? `<tr><td style="padding:4px 8px;color:#5F6F62">${a}</td><td style="padding:4px 8px"><b>${b}</b></td></tr>` : ''

  if (p.accion === 'avisar_pedido') {
    const { data: prm } = await db.from('parametros').select('valor').eq('clave', 'mails_pedidos_retiro').maybeSingle()
    const para = mails(prm?.valor)
    if (!para.length) return json({ aviso: 'sin destinatarios (parámetro mails_pedidos_retiro)' })
    const asunto = `Pedido de retiro: ${r.cliente}`
    const cuerpo = `<p>${esc(r.cliente)} pidió un retiro desde el portal.</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;margin:8px 0 16px">
      ${fila('Dirección', esc(r.direccion_ver))}${fila('Fecha que pide', r.fecha_deseada ? fd(r.fecha_deseada) + (FRANJA[r.franja] ? ' ' + FRANJA[r.franja] : '') : 'sin fecha')}
      ${fila('Residuos', residuos.join('<br>'))}${fila('Contenedores', esc(r.contenedores))}${fila('Contacto', esc([r.contacto_ver, r.telefono_ver].filter(Boolean).join(' · ')))}
      ${fila('Observaciones', esc(r.observaciones))}</table>
      <p><a href="${env('APP_URL', 'https://sercosa.netlify.app')}/retiros" style="display:inline-block;background:#0B8A22;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px;font-weight:bold">Programarlo</a></p>`
    const ok = await enviarMail(db, 'pedido_retiro', para, asunto, plantilla(asunto, cuerpo))
    return json(ok ? { aviso: `avisado a ${para.join(', ')}` } : { error: 'No salió el aviso.' }, ok ? 200 : 400)
  }

  if (p.accion === 'confirmar') {
    if (!r.fecha || r.estado !== 'programado') return json({ error: 'El retiro todavía no tiene fecha.' }, 400)
    const para = mails(r.cliente_email)
    if (!para.length) return json({ error: `${r.cliente} no tiene mail cargado (Altas → Generadores).` }, 400)
    const asunto = `Retiro programado para el ${fd(r.fecha)}`
    const cuerpo = `<p>Hola, ${esc(r.cliente)}:</p>
      <p>Programamos el retiro de residuos para el <b>${fd(r.fecha)}</b>${FRANJA[r.franja] ? ` ${FRANJA[r.franja]}` : ''}.</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;margin:8px 0 16px">
      ${fila('Dirección', esc(r.direccion_ver))}${fila('Residuos', residuos.join('<br>'))}${fila('Contenedores', esc(r.contenedores))}</table>
      <p>Si la fecha no les queda bien, respondan este mail o comuníquense con nosotros.</p>
      <p>Muchas gracias.<br>Serco Ambiental S.A.</p>`
    const ok = await enviarMail(db, 'retiro_confirmado', para, asunto, plantilla(asunto, cuerpo))
    if (!ok) return json({ error: 'No salió el mail.' }, 400)
    await db.from('retiros').update({ avisado_cliente: new Date().toISOString() }).eq('id', r.id)
    return json({ aviso: `Le avisamos a ${para.join(', ')}.` })
  }
  return json({ error: 'Acción desconocida.' }, 400)
})
