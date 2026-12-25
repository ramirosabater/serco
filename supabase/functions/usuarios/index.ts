// Función "usuarios": un administrador invita a alguien al sistema, o le manda el mail para restablecer la contraseña.
// Crear usuarios necesita la clave de servicio, por eso se hace acá y no desde el navegador.
// El restablecer también va por acá: con el control de Cloudflare activo en Supabase, el navegador necesita
// un token por pedido; con la clave de servicio no hace falta.
// Rol, alta/baja y generadores de un usuario existente se cambian directo desde la app (lo permiten los permisos de admin).
import { admin, cors, env, json, quienLlama } from '../_compartido/comun.ts'

interface Pedido { accion?: 'invitar' | 'restablecer'; email?: string; nombre?: string; rol?: string; generadores?: number[]; modulos?: string[] }
const ROLES = ['admin', 'operador', 'consulta', 'cliente']

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const quien = await quienLlama(req)
  if (!quien || quien.tipo !== 'usuario' || quien.rol !== 'admin') return json({ error: 'Solo un administrador puede invitar usuarios o restablecer contraseñas.' }, 403)

  const p = await req.json().catch(() => ({})) as Pedido
  const email = (p.email ?? '').trim().toLowerCase()
  const db = admin()
  const redirectTo = env('APP_URL', 'https://sercosa.netlify.app') + '/elegir-clave'

  if (p.accion === 'restablecer') {
    // Solo a usuarios del sistema (los de la lista de Configuración o los del portal de un cliente)
    const { data: perfil } = await db.from('perfiles').select('id').ilike('email', email.replace(/[\\%_]/g, (c) => '\\' + c)).limit(1).maybeSingle()
    if (!email || !perfil) return json({ error: 'Ese mail no es de un usuario del sistema.' }, 400)
    const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo })
    if (error) return json({ error: `No salió el mail: ${error.message}` }, 400)
    return json({ email, mensaje: `Le mandamos a ${email} un mail para elegir una contraseña nueva.` })
  }

  const nombre = (p.nombre ?? '').trim()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'El mail no es válido.' }, 400)
  if (!nombre) return json({ error: 'Falta el nombre.' }, 400)
  if (!ROLES.includes(p.rol ?? '')) return json({ error: 'Rol desconocido.' }, 400)
  const generadores = (p.generadores ?? []).filter((x) => Number.isInteger(x))
  if (p.rol === 'cliente' && !generadores.length) return json({ error: 'Un usuario del portal tiene que tener al menos un generador.' }, 400)

  let id: string, yaTenia = false
  const { data, error } = await db.auth.admin.inviteUserByEmail(email, { redirectTo, data: { nombre } })
  if (error || !data.user) {
    if (!/already|registered|exists/i.test(error?.message ?? '')) return json({ error: `No se pudo invitar: ${error?.message}` }, 400)
    // Ya tiene usuario en Supabase (por ejemplo, creado a mano o una invitación anterior que no terminó).
    // Si ya está en el sistema, no se toca; si no, se lo agrega y se le manda el mail para elegir contraseña.
    const { data: lista, error: eL } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 })
    const u = lista?.users.find((x) => (x.email ?? '').toLowerCase() === email)
    if (eL || !u) return json({ error: 'Ya existe un usuario con ese mail.' }, 400)
    const { data: perfil } = await db.from('perfiles').select('id').eq('id', u.id).maybeSingle()
    if (perfil) return json({ error: 'Ya existe un usuario con ese mail: está en la lista de arriba.' }, 400)
    id = u.id; yaTenia = true
  } else id = data.user.id
  // Módulos a los que entra (residuos, mantenimiento); si no vienen, el de siempre
  const modulos = Array.isArray(p.modulos) ? p.modulos.filter((m) => ['residuos', 'mantenimiento', 'administracion', 'seguridad'].includes(m)) : []
  const { error: e1 } = await db.from('perfiles').upsert({ id, nombre, email, rol: p.rol, activo: true, ...(modulos.length ? { modulos } : {}) })
  if (e1) return json({ error: `Se invitó pero no se pudo crear el perfil: ${e1.message}` }, 500)
  if (generadores.length) {
    const { error: e2 } = await db.from('perfil_generadores').insert(generadores.map((g) => ({ perfil_id: id, generador_id: g })))
    if (e2) return json({ error: `Se invitó pero no se pudieron asignar los generadores: ${e2.message}` }, 500)
  }
  if (yaTenia) {
    const { error: e3 } = await db.auth.resetPasswordForEmail(email, { redirectTo })
    if (e3) return json({ id, email, mensaje: `Ya tenía usuario en Supabase: lo agregamos al sistema, pero no salió el mail (${e3.message}). Probá con "Restablecer contraseña".` })
    return json({ id, email, mensaje: `Ya tenía usuario en Supabase: lo agregamos al sistema y le mandamos a ${email} un mail para elegir su contraseña.` })
  }
  return json({ id, email, mensaje: `Le mandamos a ${email} un mail para que elija su contraseña.` })
})
