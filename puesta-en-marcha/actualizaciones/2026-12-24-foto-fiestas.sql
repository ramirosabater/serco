-- =====================================================================
-- Gestión Serco · Foto de la semana: también se puede mandar un jueves
-- Un jueves informa la semana en curso (lunes a jueves) en vez de la semana pasada.
-- Sirve para adelantar la foto cuando el viernes es feriado (Navidad, Año Nuevo).
-- Se puede correr más de una vez.
-- =====================================================================

-- La semana que se informa: de lunes al día de referencia. Un jueves, viernes, sábado o domingo es la semana en curso
-- (un jueves, de lunes a jueves, comparada con lunes a jueves de la anterior: para las semanas con feriado el viernes);
-- de lunes a miércoles (por ejemplo, una prueba) es la semana pasada completa, de lunes a viernes.
create or replace function resumen_semanal(p_hoy date default null) returns jsonb
language sql stable set search_path = public as $$
  with ref as (
    select coalesce(p_hoy, (now() at time zone 'America/Argentina/Buenos_Aires')::date) as hoy
  ), rango as (
    select case when extract(isodow from hoy) >= 4 then hoy else hoy - (extract(isodow from hoy)::int + 2) end as hasta from ref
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
-- Solo para estas fiestas: la foto sale el jueves 24/12 a las 10 y el jueves 31/12 a las 17 (Argentina),
-- en vez de los viernes 25/12 y 01/01. El sábado 02/01 a las 9 vuelve sola a los viernes 17 y se borran
-- las tareas de las fiestas. Se puede correr más de una vez.
-- ---------------------------------------------------------------------
select cron.alter_job((select jobid from cron.job where jobname = 'resumen-semanal'), schedule := '0 20 31 12 *');
select cron.schedule('foto-navidad', '0 13 24 12 *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/avisos',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')),
    body := '{"solo":"semanal"}'::jsonb,
    timeout_milliseconds := 60000)
$job$);
select cron.schedule('foto-vuelve-a-viernes', '0 12 2 1 *', $job$
  select cron.alter_job((select jobid from cron.job where jobname = 'resumen-semanal'), schedule := '0 20 * * 5');
  select cron.unschedule('foto-navidad');
  select cron.unschedule('foto-vuelve-a-viernes');
$job$);
select jobname, schedule, active from cron.job order by jobname;
