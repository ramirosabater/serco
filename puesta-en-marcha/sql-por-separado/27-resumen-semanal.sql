-- =====================================================================
-- Gestión Serco · Foto de la semana por mail (viernes 17 h)
--
-- Un mail tipo tablero con lo que pasó en la semana (lunes a viernes) comparado con la semana anterior,
-- y cómo quedó todo al cierre: qué hay en planta, qué falta certificar y qué vence.
--   - Destinatarios: parámetro mails_resumen_semanal (Configuración → Parámetros). Vacío = no se manda.
--   - Lo manda la función "avisos" con {"solo":"semanal"}; la tarea programada "resumen-semanal" la llama
--     los viernes a las 20:00 UTC (17:00 de Argentina). Configuración → Avisos tiene el botón de prueba.
-- Se puede correr más de una vez.
-- =====================================================================

insert into parametros (clave, valor, descripcion) values
  ('mails_resumen_semanal', '', 'Mails que reciben los viernes a las 17 la foto de la semana (separados por coma)')
on conflict (clave) do nothing;

-- La semana que se informa: de lunes al día de referencia. Un viernes, sábado o domingo es la semana en curso;
-- de lunes a jueves (por ejemplo, una prueba) es la semana pasada completa, de lunes a viernes.
create or replace function resumen_semanal(p_hoy date default null) returns jsonb
language sql stable set search_path = public as $$
  with ref as (
    select coalesce(p_hoy, (now() at time zone 'America/Argentina/Buenos_Aires')::date) as hoy
  ), rango as (
    select case when extract(isodow from hoy) >= 5 then hoy else hoy - (extract(isodow from hoy)::int + 2) end as hasta from ref
  ), r as (
    select hasta - (extract(isodow from hasta)::int - 1) as desde, hasta,
           hasta - (extract(isodow from hasta)::int - 1) - 7 as desde_ant, hasta - 7 as hasta_ant from rango
  ), reales as (            -- manifiestos que cuentan como retiros (sin anulados ni formularios de viaje)
    select m.id, m.fecha, m.generador_id from manifiestos m, r
    where not m.anulado and m.viaje_id is null and m.fecha between r.desde_ant and r.hasta
  ), items as (
    select x.fecha, x.generador_id, i.corriente_id, i.cantidad, i.um, (x.fecha >= r.desde) as actual
    from reales x join manifiesto_items i on i.manifiesto_id = x.id cross join r
  ), sem as (
    select (x.fecha >= r.desde) as actual, count(*) as manifiestos, count(distinct x.generador_id) as generadores
    from reales x cross join r group by 1
  ), vol as (
    select actual, coalesce(sum(cantidad) filter (where um = 'KGS'), 0) as kgs, coalesce(sum(cantidad) filter (where um = 'LTS'), 0) as lts
    from items group by 1
  ), dias as (
    select d::date as dia from r, generate_series(r.desde, r.hasta, interval '1 day') d
  ), abiertos as (         -- foto al cierre, como el tablero: manifiestos del último año todavía sin disposición final
    select m.id, e.etapa from manifiestos m join manifiesto_etapas e on e.manifiesto_id = m.id
    where not m.anulado and m.viaje_id is null and m.fecha > current_date - 365 and e.etapa < 3
  ), en_planta as (
    select count(distinct a.id) as manifiestos,
           coalesce(sum(i.cantidad) filter (where i.um = 'KGS'), 0) as kgs, coalesce(sum(i.cantidad) filter (where i.um = 'LTS'), 0) as lts
    from abiertos a join manifiesto_items i on i.manifiesto_id = a.id
    where a.etapa = 1 and i.estado = 'almacenado'
  ), flota as (
    select * from alertas_vencimiento where tipo in ('camion', 'chofer', 'transportista', 'planta', 'operador')
  )
  select jsonb_build_object(
    'desde', r.desde, 'hasta', r.hasta, 'desde_ant', r.desde_ant, 'hasta_ant', r.hasta_ant,
    'semana', jsonb_build_object(
      'manifiestos', coalesce((select manifiestos from sem where actual), 0),
      'generadores', coalesce((select generadores from sem where actual), 0),
      'kgs', coalesce((select kgs from vol where actual), 0),
      'lts', coalesce((select lts from vol where actual), 0),
      'anulados', (select count(*) from manifiestos m where m.anulado and m.fecha between r.desde and r.hasta),
      'ingresos_planta', (select count(*) from manifiestos m where not m.anulado and m.ingreso_planta between r.desde and r.hasta),
      'viajes', (select count(*) from manifiestos_nacion n where n.fecha between r.desde and r.hasta),
      'certificados_operador', (select count(*) from certificados c where c.fecha between r.desde and r.hasta)),
    'anterior', jsonb_build_object(
      'manifiestos', coalesce((select manifiestos from sem where not actual), 0),
      'generadores', coalesce((select generadores from sem where not actual), 0),
      'kgs', coalesce((select kgs from vol where not actual), 0),
      'lts', coalesce((select lts from vol where not actual), 0),
      'viajes', (select count(*) from manifiestos_nacion n where n.fecha between r.desde_ant and r.hasta_ant),
      'certificados_operador', (select count(*) from certificados c where c.fecha between r.desde_ant and r.hasta_ant)),
    'por_dia', (select jsonb_agg(jsonb_build_object('dia', d.dia,
                  'manifiestos', (select count(*) from reales x where x.fecha = d.dia),
                  'kgs', (select coalesce(sum(cantidad), 0) from items i where i.fecha = d.dia and i.um = 'KGS'),
                  'lts', (select coalesce(sum(cantidad), 0) from items i where i.fecha = d.dia and i.um = 'LTS')) order by d.dia) from dias d),
    'corrientes', (select coalesce(jsonb_agg(t order by t.total desc), '[]') from (
                    select c.codigo, c.descripcion, sum(i.cantidad) filter (where i.um = 'KGS') as kgs, sum(i.cantidad) filter (where i.um = 'LTS') as lts,
                           count(*) as residuos, sum(i.cantidad) as total
                    from items i join corrientes c on c.id = i.corriente_id where i.actual
                    group by c.codigo, c.descripcion order by sum(i.cantidad) desc limit 6) t),
    'generadores', (select coalesce(jsonb_agg(t order by t.total desc), '[]') from (
                    select g.nombre, sum(i.cantidad) filter (where i.um = 'KGS') as kgs, sum(i.cantidad) filter (where i.um = 'LTS') as lts,
                           count(distinct i.fecha) as dias, sum(i.cantidad) as total
                    from items i join generadores g on g.id = i.generador_id where i.actual
                    group by g.nombre order by sum(i.cantidad) desc limit 6) t),
    'en_planta', (select to_jsonb(e) from en_planta e),
    'etapas', (select jsonb_build_array(count(*) filter (where etapa = 0), count(*) filter (where etapa = 1), count(*) filter (where etapa = 2)) from abiertos),
    -- como la pantalla de Certificados al cliente: lo de los últimos 6 meses
    'certificados_cliente_pendientes', (select count(*) from certificados_serco_pendientes where certificado_fecha >= current_date - interval '6 months'),
    'vencimientos', jsonb_build_object(
      'vencidos', (select count(distinct (tipo, id)) from flota where estado = 'vencido'),
      'por_vencer', (select count(distinct (tipo, id)) from flota where estado = 'por_vencer'),
      'generadores_vencidos', (select count(distinct id) from alertas_vencimiento where tipo = 'generador' and estado = 'vencido'),
      'proximos', (select coalesce(jsonb_agg(t order by t.vto), '[]') from (
                    select tipo, nombre, documento, vto, dias from alertas_vencimiento
                    where tipo <> 'generador' and estado = 'por_vencer' order by vto limit 6) t))
  )
  from r
$$;
revoke all on function resumen_semanal(date) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Tarea programada: viernes 17:00 de Argentina (20:00 UTC).
-- Usa los mismos secretos del Vault que los avisos diarios (project_url y service_role_key).
-- Si todavía no están, avisa y no programa nada: ver puesta-en-marcha/RESUMEN-SEMANAL.md.
-- ---------------------------------------------------------------------
do $do$
begin
  if to_regnamespace('cron') is null or to_regnamespace('net') is null then
    raise notice 'Falta activar las extensiones pg_cron y pg_net (Database → Extensions). No se programó el envío.';
  elsif to_regclass('vault.decrypted_secrets') is null
     or not exists (select 1 from vault.decrypted_secrets where name = 'project_url')
     or not exists (select 1 from vault.decrypted_secrets where name = 'service_role_key') then
    raise notice 'Faltan los secretos project_url y service_role_key en el Vault. No se programó el envío (ver RESUMEN-SEMANAL.md).';
  else
    perform cron.schedule('resumen-semanal', '0 20 * * 5', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/avisos',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')),
        body := '{"solo":"semanal"}'::jsonb,
        timeout_milliseconds := 60000)
    $job$);
    raise notice 'Programado: resumen-semanal, los viernes a las 17 (hora de Argentina).';
  end if;
end $do$;
