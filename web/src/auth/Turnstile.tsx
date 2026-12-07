import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

// Control "no soy un robot" de Cloudflare Turnstile en el ingreso.
// Supabase (Auth → Attack Protection → CAPTCHA) verifica el token en cada inicio de sesión y pedido de contraseña.
// Sin VITE_TURNSTILE_SITEKEY (copia local, pruebas en la PC) no se muestra y no se pide.
export const SITEKEY = (import.meta.env.VITE_TURNSTILE_SITEKEY as string | undefined)?.trim() || ''

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string
  reset: (id: string) => void
  remove: (id: string) => void
}
declare global { interface Window { turnstile?: TurnstileApi } }

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let cargando: Promise<void> | null = null
function cargarScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  if (!cargando) {
    cargando = new Promise((ok, mal) => {
      const s = document.createElement('script')
      s.src = SCRIPT; s.async = true; s.defer = true
      s.onload = () => ok()
      s.onerror = () => { cargando = null; mal(new Error('No se pudo cargar el control de Cloudflare')) }
      document.head.appendChild(s)
    })
  }
  return cargando
}

export interface TurnstileRef { reiniciar: () => void }

/** Llama a onToken con el token (o '' cuando vence o falla). Cada token sirve para un solo intento: después de usarlo, reiniciar(). */
export const Turnstile = forwardRef<TurnstileRef, { onToken: (t: string) => void; onError?: (msg: string) => void }>(
  function Turnstile({ onToken, onError }, ref) {
    const caja = useRef<HTMLDivElement>(null)
    const id = useRef<string | null>(null)
    const cb = useRef({ onToken, onError })
    cb.current = { onToken, onError }

    useImperativeHandle(ref, () => ({
      reiniciar: () => { cb.current.onToken(''); if (id.current && window.turnstile) window.turnstile.reset(id.current) },
    }), [])

    useEffect(() => {
      if (!SITEKEY) return
      let vivo = true
      cargarScript().then(() => {
        if (!vivo || !caja.current || !window.turnstile) return
        id.current = window.turnstile.render(caja.current, {
          sitekey: SITEKEY,
          language: 'es',
          theme: 'light',
          callback: (t: string) => cb.current.onToken(t),
          'expired-callback': () => cb.current.onToken(''),
          'error-callback': () => { cb.current.onToken(''); cb.current.onError?.('No se pudo hacer el control de seguridad. Recargá la página y volvé a probar.') },
        })
      }).catch((e) => cb.current.onError?.(String(e.message ?? e)))
      return () => {
        vivo = false
        if (id.current && window.turnstile) window.turnstile.remove(id.current)
        id.current = null
      }
    }, [])

    if (!SITEKEY) return null
    return <div ref={caja} className="turnstile" />
  })
