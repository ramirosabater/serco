import { useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { devJwt } from '../lib/supabase'
import { eleccionHecha, MODULOS, modulosDe, recordar } from '../lib/modulos'

// Pantalla intermedia después del ingreso: un botón grande por cada módulo al que entra el usuario.
export default function Inicio() {
  const { perfil, salir } = useAuth()
  const nav = useNavigate()
  const mios = MODULOS.filter((m) => modulosDe(perfil).includes(m.id))

  useEffect(() => { eleccionHecha() }, [])
  // Con un solo módulo no hay nada que elegir
  useEffect(() => {
    if (mios.length === 1) { recordar(mios[0].id); nav(mios[0].inicio, { replace: true }) }
  }, [mios.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const nombre = (perfil?.nombre ?? '').split(' ')[0]
  return (
    <div className="inicio">
      <header className="inicio-top">
        <img src="/serco-logo.png" alt="Serco Ambiental" />
        <div className="usuario"><span>{perfil?.nombre}</span>{!devJwt && <button onClick={salir}>Salir</button>}</div>
      </header>
      <main>
        <h1>Hola{nombre ? `, ${nombre}` : ''}</h1>
        <p className="sub">Elegí un área para trabajar.</p>
        {mios.length === 0 && <p className="aviso haz">Tu usuario no tiene ningún módulo habilitado. Pedile al administrador que te lo habilite.</p>}
        <div className="modulos">
          {mios.map((m) => (
            <Link key={m.id} to={m.inicio} className="modulo" style={{ '--mc': m.color } as React.CSSProperties} onClick={() => recordar(m.id)}>
              <span className="icono" aria-hidden="true">{m.icono}</span>
              <h2>{m.titulo}</h2>
              <p>{m.texto}</p>
              <span className="entrar">Entrar <span aria-hidden="true">→</span></span>
            </Link>
          ))}
        </div>
      </main>
    </div>
  )
}
