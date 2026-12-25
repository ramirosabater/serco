import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { cuitF } from '../adm/comun'
import { fd, SECTORES, type Persona } from './comun'

interface Fila { fecha: string; cantidad: number; marca: string | null; modelo: string | null; talle: string | null; certificado: boolean | null; elemento: string }

// Constancia de entrega de ropa de trabajo y elementos de protección personal (formato de la Res. SRT 299/11, Anexo I).
// Sale con todas las entregas de la persona (o desde una fecha) y una columna para la firma de cada renglón.
export default function SyhConstancia() {
  const { id } = useParams()
  const [sp, setSp] = useSearchParams()
  const desde = sp.get('desde') ?? ''
  const [p, setP] = useState<Persona | null>(null)
  const [filas, setFilas] = useState<Fila[]>([])
  const [emisor, setEmisor] = useState<Record<string, string>>({})
  const [elementosPuesto, setElementosPuesto] = useState('')

  useEffect(() => {
    supabase.from('syh_personas').select('*').eq('id', Number(id)).maybeSingle().then(({ data }) => setP(data as Persona | null))
    let q = supabase.from('syh_epp_entregas').select('fecha, syh_epp_entrega_items(cantidad, marca, modelo, talle, certificado, syh_epp_elementos(nombre))').eq('persona_id', Number(id)).order('fecha')
    if (desde) q = q.gte('fecha', desde)
    q.then(({ data }) => {
      const l: Fila[] = []
      for (const e of (data ?? []) as unknown as { fecha: string; syh_epp_entrega_items: { cantidad: number; marca: string | null; modelo: string | null; talle: string | null; certificado: boolean | null; syh_epp_elementos: { nombre: string } | null }[] }[])
        for (const i of e.syh_epp_entrega_items) l.push({ fecha: e.fecha, cantidad: i.cantidad, marca: i.marca, modelo: [i.modelo, i.talle && `talle ${i.talle}`].filter(Boolean).join(' · ') || null, talle: i.talle, certificado: i.certificado, elemento: i.syh_epp_elementos?.nombre ?? '' })
      setFilas(l)
      setElementosPuesto([...new Set(l.map((x) => x.elemento))].join(', '))
    })
    supabase.from('parametros').select('clave, valor').like('clave', 'fact_%').then(({ data }) => setEmisor(Object.fromEntries((data ?? []).map((x) => [x.clave, String(x.valor ?? '')]))))
  }, [id, desde])
  useEffect(() => { document.body.classList.add('modo-factura'); return () => document.body.classList.remove('modo-factura') }, [])
  const vacias = Math.max(0, 14 - filas.length)

  return (
    <>
      <div className="no-imprimir barra-factura">
        <Link to={`/seguridad/personal/${id}`}>← Volver a la ficha</Link>
        <label className="small">Desde <input type="date" value={desde} onChange={(e) => setSp(e.target.value ? { desde: e.target.value } : {})} /></label>
        <button className="pri" onClick={() => window.print()}>Imprimir o guardar en PDF</button>
      </div>
      <div className="factura constancia">
        <div className="f-cab" style={{ gridTemplateColumns: '1fr' }}>
          <div className="f-datos" style={{ textAlign: 'center' }}>
            <b className="f-titulo">CONSTANCIA DE ENTREGA DE ROPA DE TRABAJO Y ELEMENTOS DE PROTECCIÓN PERSONAL</b>
            <span>Resolución SRT 299/11 · Anexo I</span>
          </div>
        </div>
        <div className="f-cliente">
          <span>Razón social: <b>{emisor.fact_razon_social || 'SERCO AMBIENTAL S.A.'}</b></span>
          <span>CUIT: <b>{cuitF(emisor.fact_cuit) || '—'}</b></span>
          <span style={{ flexBasis: '100%' }}>Dirección: <b>{emisor.fact_domicilio || '—'}</b></span>
        </div>
        <div className="f-cliente">
          <span>Nombre y apellido del trabajador: <b>{p?.nombre}</b></span>
          <span>DNI: <b>{p?.dni ?? '—'}</b></span>
          <span style={{ flexBasis: '100%' }}>Descripción breve del puesto de trabajo: <b>{[p?.puesto, p ? SECTORES[p.sector] : ''].filter(Boolean).join(' · ')}</b></span>
          <span style={{ flexBasis: '100%' }}>Elementos de protección personal necesarios para el trabajador, según el puesto de trabajo: <b>{elementosPuesto}</b></span>
        </div>
        <table className="f-items">
          <thead><tr><th></th><th>Producto</th><th>Tipo / modelo</th><th>Marca</th><th>Posee certificación (sí / no)</th><th>Cantidad</th><th>Fecha de entrega</th><th>Firma del trabajador</th></tr></thead>
          <tbody>
            {filas.map((f, k) => (
              <tr key={k}><td>{k + 1}</td><td>{f.elemento}</td><td>{f.modelo ?? ''}</td><td>{f.marca ?? ''}</td><td>{f.certificado == null ? '' : f.certificado ? 'Sí' : 'No'}</td>
                <td>{f.cantidad}</td><td>{fd(f.fecha)}</td><td></td></tr>))}
            {Array.from({ length: vacias }, (_, k) => <tr key={`v${k}`}><td>{filas.length + k + 1}</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>)}
          </tbody>
        </table>
        <p className="small" style={{ marginTop: 10 }}>Información adicional:</p>
        <div className="hr-lineas" />
      </div>
    </>
  )
}
