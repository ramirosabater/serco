import { useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { SITEKEY, Turnstile, type TurnstileRef } from './Turnstile'
import { pedirEleccion } from '../lib/modulos'

export default function Ingreso() {
  const [email, setEmail] = useState('')
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [token, setToken] = useState('')
  const control = useRef<TurnstileRef>(null)
  const faltaControl = !!SITEKEY && !token

  /** El token de Cloudflare sirve para un solo intento: después de usarlo se pide otro */
  function usarToken() {
    const t = token || undefined
    control.current?.reiniciar()
    return t
  }
  const errorLegible = (m: string) =>
    m === 'Invalid login credentials' ? 'El mail o la contraseña no coinciden.'
      : /captcha/i.test(m) ? 'No pasó el control de seguridad. Esperá a que aparezca el tilde verde y volvé a probar.'
      : m

  async function entrar(e: FormEvent) {
    e.preventDefault()
    if (faltaControl) { setError('Esperá a que termine el control de seguridad (el tilde verde) y volvé a tocar "Entrar".'); return }
    setError(''); setAviso(''); setEnviando(true)
    const { error } = await supabase.auth.signInWithPassword({ email, password: clave, options: { captchaToken: usarToken() } })
    setEnviando(false)
    if (error) setError(errorLegible(error.message))
    else pedirEleccion() // después de entrar, la pantalla para elegir el módulo
  }

  async function olvide() {
    if (!email) { setError('Escribí tu mail y volvé a tocar "Olvidé mi contraseña".'); return }
    if (faltaControl) { setError('Esperá a que termine el control de seguridad (el tilde verde) y volvé a tocar "Olvidé mi contraseña".'); return }
    setError('')
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/elegir-clave', captchaToken: usarToken() })
    if (error) setError(errorLegible(error.message))
    else setAviso('Te mandamos un mail para elegir una contraseña nueva.')
  }

  return (
    <div className="ingreso">
      <form className="card stack" onSubmit={entrar}>
        <div>
          <img src="/serco-logo.png" alt="Serco Ambiental" />
          <h1>Gestión de residuos</h1>
          <p className="muted" style={{ margin: 0 }}>Entrá con tu mail de trabajo.</p>
        </div>
        <label className="campo">Mail
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="campo">Contraseña
          <input type="password" autoComplete="current-password" required value={clave} onChange={(e) => setClave(e.target.value)} />
        </label>
        <Turnstile ref={control} onToken={setToken} onError={setError} />
        {error && <div className="aviso bad" role="alert">{error}</div>}
        {aviso && <div className="aviso ok" role="status">{aviso}</div>}
        <button className="pri" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
        <button type="button" className="link" onClick={olvide}>Olvidé mi contraseña</button>
      </form>
    </div>
  )
}
