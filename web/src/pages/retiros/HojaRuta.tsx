import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { supabase } from '../../lib/supabase'
import { fd } from '../mant/comun'
import { FRANJAS } from '../PortalExtra'
import { cantidades, diaSemana, urlRecorrido, useCorrientes, type Retiro } from './comun'

// Hoja de ruta de un camión para un día (A4), para imprimir y darle al chofer.
// El QR abre el recorrido en Google Maps desde el celular.
export default function HojaRuta() {
  const [sp] = useSearchParams()
  const dia = sp.get('dia') ?? ''
  const camion = Number(sp.get('camion'))
  const [lista, setLista] = useState<Retiro[] | null>(null)
  const [origen, setOrigen] = useState('')
  const [qr, setQr] = useState('')
  const cs = useCorrientes()

  useEffect(() => {
    supabase.from('retiros_vista').select('*').eq('fecha', dia).eq('camion_id', camion).in('estado', ['programado', 'hecho']).order('orden', { nullsFirst: false }).order('id')
      .then(({ data }) => setLista((data ?? []) as Retiro[]))
    supabase.from('parametros').select('valor').eq('clave', 'ret_origen_ruta').maybeSingle().then(({ data }) => setOrigen(String(data?.valor ?? '')))
  }, [dia, camion])
  const ruta = lista ? urlRecorrido(origen, lista.map((r) => [r.direccion_ver, r.ciudad].filter(Boolean).join(', '))) : null
  useEffect(() => { if (ruta) QRCode.toDataURL(ruta, { margin: 0, width: 200 }).then(setQr); else setQr('') }, [ruta])
  useEffect(() => { document.body.classList.add('modo-factura'); return () => document.body.classList.remove('modo-factura') }, [])

  if (lista === null) return <p className="cargando" style={{ padding: 28 }}>Cargando…</p>
  const patente = lista[0]?.patente ?? '', chofer = lista.find((r) => r.chofer)?.chofer
  return (
    <>
      <div className="no-imprimir barra-factura">
        <Link to={`/retiros?dia=${dia}`}>← Programación</Link>
        <button className="pri" onClick={() => window.print()}>Imprimir o guardar en PDF</button>
      </div>
      <div className="factura hoja-ruta">
        <div className="hr-cab">
          <img src="/serco-logo.png" alt="" />
          <div><b className="f-titulo">HOJA DE RUTA</b><span>{diaSemana(dia)} {fd(dia)}</span></div>
          <div><span>Camión: <b>{patente}</b></span><span>Chofer: <b>{chofer ?? '—'}</b></span><span>{lista.length} {lista.length === 1 ? 'retiro' : 'retiros'}</span></div>
          {qr && <figure><img src={qr} alt="QR del recorrido en Google Maps" /><figcaption>Recorrido</figcaption></figure>}
        </div>
        {!lista.length ? <p>No hay retiros programados para este camión ese día.</p> : (
          <table className="f-items">
            <thead><tr><th>#</th><th>Cliente y dirección</th><th>Qué retirar</th><th>Contacto</th><th>Manifiesto</th><th>Hora llegada</th><th>Firma</th></tr></thead>
            <tbody>{lista.map((r, k) => (
              <tr key={r.id}>
                <td><b>{k + 1}</b></td>
                <td><b>{r.cliente}</b><br />{[r.direccion_ver, r.ciudad].filter(Boolean).join(', ')}{r.franja !== 'todo_el_dia' && <><br /><i>{FRANJAS[r.franja]}</i></>}
                  {(r.observaciones || r.notas) && <><br /><small>{[r.observaciones, r.notas].filter(Boolean).join(' · ')}</small></>}</td>
                <td>{cantidades(r, cs) || '—'}{r.contenedores && <><br /><small>{r.contenedores}</small></>}</td>
                <td>{r.contacto_ver}{r.telefono_ver && <><br />{r.telefono_ver}</>}</td>
                <td>{r.manifiesto_numero ?? ''}</td><td></td><td></td>
              </tr>))}</tbody>
          </table>)}
        <p className="small" style={{ marginTop: 18 }}>Observaciones del chofer:</p>
        <div className="hr-lineas" />
      </div>
    </>
  )
}
