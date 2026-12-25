# Módulo de seguridad e higiene

Personal, EPP, capacitaciones, accidentes e incidentes, exámenes médicos y seguros, inspecciones y matafuegos.
Se entra desde la pantalla de módulos (tarjeta **Seguridad e higiene**).

## Quién entra

- **Técnico externo:** invitarlo en Configuración → Usuarios con rol **Operador** y solo el módulo **Seguridad e higiene**. Entra directo al módulo y no ve los otros.
- **Administración:** tildarle también **Seguridad e higiene**.
- Los escaneos del módulo (aptos médicos, constancias, denuncias) solo los abren los administradores y quienes tienen el módulo.

## Por dónde empezar

1. **Personal → "Traer los choferes de la flota"**, y agregar al resto (planta, taller, oficina) con su sector y puesto.
2. **Capacitaciones → "Temas y a quiénes les corresponden"**: revisar cada cuántos meses se repite cada tema y a qué sectores les toca.
3. **Salud y ART:** cargar la póliza de la ART y los demás seguros, y el último examen de cada persona.
4. **Matafuegos:** cada matafuego (en planta y en cada camión) con el vencimiento de la carga y de la prueba hidráulica; kits antiderrame y botiquines.
5. En Configuración → Parámetros, `syh_inicio_sin_accidentes`: desde qué fecha se cuentan los días sin accidentes, si no hay ninguno cargado.

## Qué hace cada parte

- **Tablero:** días sin accidentes y todo lo que está vencido, vence pronto (30 días, parámetro `syh_aviso_dias`) o falta cargar.
- **EPP:** cada entrega (qué, cuántos, talle, marca, si tiene certificación). La **constancia de la Res. SRT 299/11** de cada persona sale con todas sus entregas para imprimir y firmar; después se marca firmada o se sube escaneada. El recambio sale de la vida útil de cada elemento.
- **Capacitaciones:** tema, fecha, quién la dio, horas y asistentes. Sale la **planilla de asistencia** para firmar.
- **Accidentes:** accidentes de trabajo, in itinere, incidentes, casi accidentes, derrames e incendios. Lesión, días perdidos y siniestro de la ART; la investigación (causas), las acciones, el responsable y el plazo.
- **Salud y ART:** exámenes preocupacionales, periódicos, de egreso y de retorno, con el resultado y el vencimiento.
- **Inspecciones:** con listas de control para la planta, el depósito y los camiones (se pueden cambiar). Lo que está mal queda como **hallazgo** hasta marcarlo resuelto.
