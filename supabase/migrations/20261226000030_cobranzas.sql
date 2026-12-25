-- =====================================================================
-- Gestión Serco · Administración: cobranzas
--
--  Cuenta corriente de cada cliente: facturas emitidas (menos notas de crédito) y cobros.
--  Cobro = recibo numerado con sus valores (transferencia, cheque, eCheq, efectivo…), las retenciones
--  que hizo el cliente (IIBB, Ganancias, IVA, SUSS) y a qué facturas se imputa. Lo no imputado queda "a cuenta".
--  Un recibo no se borra ni se cambia: se anula (con motivo) y se hace otro.
--  Aviso por mail al cliente de sus facturas vencidas (apagado hasta que Serco lo prenda).
--  El cliente ve su cuenta, sus facturas y sus recibos en el portal.
-- Se puede correr más de una vez. Necesita la actualización de administración (2026-12-25-administracion.sql).
-- =====================================================================

insert into parametros (clave, valor, descripcion) values
  ('cob_recibo_punto_venta', '1', 'Cobranzas: punto de venta de los recibos'),
  ('cob_recibo_desde', '1', 'Cobranzas: número del primer recibo que emite el sistema (si ya usaban talonario, el siguiente al último)'),
  ('cob_aviso_vencidas', 'no', 'Cobranzas: mandar mail a los clientes con facturas vencidas (si / no)'),
  ('cob_aviso_cada_dias', '7', 'Cobranzas: cada cuántos días se repite el aviso al mismo cliente mientras siga debiendo'),
  ('cob_mails_copia', '', 'Cobranzas: mails de Serco que reciben el resumen de los avisos mandados'),
  ('cob_datos_pago', '', 'Cobranzas: datos para pagar que salen en el aviso y en el portal (banco, CBU, alias)')
on conflict (clave) do nothing;

/** Ambiente de facturación vigente: la cuenta corriente solo cuenta las facturas de ese ambiente
    (las de homologación son pruebas de ARCA y no valen) */
create or replace function fact_ambiente_actual() returns text language sql stable security definer set search_path = public as $$
  select coalesce((select valor from parametros where clave = 'fact_ambiente'), 'homologacion')
$$;
create or replace function hoy_ar() returns date language sql stable as $$ select (now() at time zone 'America/Argentina/Buenos_Aires')::date $$;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------
create table if not exists adm_cobros (                 -- un recibo
  id              bigint generated always as identity primary key,
  generador_id    bigint not null references generadores(id),
  fecha           date not null,
  punto_venta     int not null,
  numero          bigint not null,
  total           numeric(14,2) not null check (total > 0),   -- valores + retenciones
  ambiente        text not null,
  notas           text,
  anulado         boolean not null default false,
  anulado_motivo  text,
  anulado_por     uuid references perfiles(id) on delete set null,
  creado_por      uuid default auth.uid() references perfiles(id) on delete set null,
  creado          timestamptz not null default now(),
  unique (punto_venta, numero)
);
create table if not exists adm_cobro_valores (          -- con qué pagó
  id          bigint generated always as identity primary key,
  cobro_id    bigint not null references adm_cobros(id) on delete cascade,
  medio       text not null check (medio in ('transferencia', 'deposito', 'cheque', 'echeq', 'efectivo', 'otro')),
  banco       text,
  referencia  text,                  -- nº de operación o de cheque
  fecha_pago  date,                  -- fecha de cobro del cheque
  importe     numeric(14,2) not null check (importe > 0)
);
create table if not exists adm_cobro_retenciones (      -- lo que retuvo el cliente
  id            bigint generated always as identity primary key,
  cobro_id      bigint not null references adm_cobros(id) on delete cascade,
  tipo          text not null check (tipo in ('iibb', 'ganancias', 'iva', 'suss', 'otra')),
  jurisdiccion  text,                -- para IIBB: provincia
  certificado   text,                -- nº del certificado de retención
  importe       numeric(14,2) not null check (importe > 0)
);
create table if not exists adm_cobro_facturas (         -- a qué facturas se imputa
  cobro_id    bigint not null references adm_cobros(id) on delete cascade,
  factura_id  bigint not null references adm_facturas(id),
  importe     numeric(14,2) not null check (importe > 0),
  primary key (cobro_id, factura_id)
);
create table if not exists adm_avisos_cobranza (        -- avisos de vencidas mandados a cada cliente
  id            bigint generated always as identity primary key,
  generador_id  bigint not null references generadores(id) on delete cascade,
  enviado       timestamptz not null default now(),
  email         text,
  facturas      jsonb,
  total         numeric(14,2),
  automatico    boolean not null default true,
  ok            boolean not null
);
create index if not exists adm_cobros_generador on adm_cobros (generador_id, fecha desc);
create index if not exists adm_cobro_facturas_factura on adm_cobro_facturas (factura_id);
create index if not exists adm_facturas_generador on adm_facturas (generador_id, fecha desc);
create index if not exists adm_facturas_asociada on adm_facturas (factura_asociada_id) where factura_asociada_id is not null;
create index if not exists adm_avisos_cobranza_generador on adm_avisos_cobranza (generador_id, enviado desc);

-- Un recibo no se cambia: solo se anula, una vez
create or replace function adm_cobro_inmutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Un recibo no se borra: se anula.'; end if;
  if old.anulado then raise exception 'El recibo ya está anulado.'; end if;
  if new.anulado and (new.generador_id, new.fecha, new.punto_venta, new.numero, new.total, new.ambiente)
                  is not distinct from (old.generador_id, old.fecha, old.punto_venta, old.numero, old.total, old.ambiente) then
    if coalesce(trim(new.anulado_motivo), '') = '' then raise exception 'Falta el motivo de la anulación.'; end if;
    return new;
  end if;
  raise exception 'Un recibo no se cambia: se anula y se hace otro.';
end $$;
drop trigger if exists adm_cobros_inmutable on adm_cobros;
create trigger adm_cobros_inmutable before update or delete on adm_cobros for each row execute function adm_cobro_inmutable();

do $$ declare t text;
begin
  foreach t in array array['adm_cobros', 'adm_cobro_valores', 'adm_cobro_retenciones', 'adm_cobro_facturas'] loop
    execute format('drop trigger if exists %I on %I', t || '_historial', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function registrar_historial()', t || '_historial', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Vistas
-- ---------------------------------------------------------------------
/** Cada factura (no las notas de crédito) con lo cobrado y lo que falta */
create or replace view adm_facturas_saldo with (security_invoker = true) as
  with x as (
    select f.id, f.generador_id, f.liquidacion_id, f.tipo_cbte, f.punto_venta, f.numero, f.fecha, f.vencimiento_pago,
      f.serv_desde, f.serv_hasta, f.cliente_nombre, f.cliente_cuit, f.neto, f.iva, f.total, f.cae, f.ambiente,
      coalesce((select sum(n.total) from adm_facturas n where n.factura_asociada_id = f.id and n.estado = 'autorizada' and n.tipo_cbte in (3, 8, 13)), 0) as nc,
      coalesce((select sum(cf.importe) from adm_cobro_facturas cf join adm_cobros c on c.id = cf.cobro_id and not c.anulado where cf.factura_id = f.id), 0) as cobrado
    from adm_facturas f
    where f.tipo_cbte in (1, 6, 11) and f.estado = 'autorizada' and f.ambiente = fact_ambiente_actual()
  )
  select x.*, greatest(x.total - x.nc - x.cobrado, 0) as saldo,
    case when x.nc >= x.total - 0.01 then 'anulada'
         when x.total - x.nc - x.cobrado <= 0.01 then 'cobrada'
         when x.vencimiento_pago < hoy_ar() then 'vencida'
         when x.cobrado > 0 then 'parcial' else 'pendiente' end as estado,
    case when x.vencimiento_pago < hoy_ar() and x.total - x.nc - x.cobrado > 0.01 then hoy_ar() - x.vencimiento_pago end as dias_vencida
  from x;

/** Recibos con lo imputado y lo que quedó a cuenta */
create or replace view adm_cobros_vista with (security_invoker = true) as
  select c.*, g.nombre as cliente, g.cuit as cliente_cuit,
    coalesce((select sum(importe) from adm_cobro_retenciones where cobro_id = c.id), 0) as retenciones,
    coalesce((select sum(importe) from adm_cobro_facturas where cobro_id = c.id), 0) as imputado,
    c.total - coalesce((select sum(importe) from adm_cobro_facturas where cobro_id = c.id), 0) as a_cuenta,
    (select string_agg(distinct v.medio, ', ') from adm_cobro_valores v where v.cobro_id = c.id) as medios
  from adm_cobros c join generadores g on g.id = c.generador_id
  where c.ambiente = fact_ambiente_actual();

/** Cuenta corriente resumida por cliente */
create or replace view adm_cuenta_clientes with (security_invoker = true) as
  with f as (
    select generador_id, sum(total - nc) as facturado, sum(saldo) as saldo_facturas,
      sum(saldo) filter (where estado = 'vencida') as vencido, max(dias_vencida) as dias_mas_vieja,
      min(vencimiento_pago) filter (where saldo > 0.01) as proximo_vencimiento, max(fecha) as ultima_factura,
      count(*) filter (where saldo > 0.01) as facturas_pendientes
    from adm_facturas_saldo group by generador_id
  ), c as (
    select generador_id, sum(total) as cobrado, sum(a_cuenta) as a_cuenta, max(fecha) as ultimo_cobro
    from adm_cobros_vista where not anulado group by generador_id
  )
  select g.id as generador_id, g.nombre, g.cuit, g.email, g.telefono, g.condicion_iva,
    coalesce(f.facturado, 0) as facturado, coalesce(c.cobrado, 0) as cobrado,
    coalesce(f.facturado, 0) - coalesce(c.cobrado, 0) as saldo,        -- negativo: saldo a favor del cliente
    coalesce(f.vencido, 0) as vencido, coalesce(c.a_cuenta, 0) as a_cuenta,
    f.dias_mas_vieja, f.proximo_vencimiento, f.ultima_factura, c.ultimo_cobro, coalesce(f.facturas_pendientes, 0) as facturas_pendientes,
    (select max(enviado) from adm_avisos_cobranza a where a.generador_id = g.id and a.ok) as ultimo_aviso
  from generadores g left join f on f.generador_id = g.id left join c on c.generador_id = g.id
  where f.generador_id is not null or c.generador_id is not null;

/** Movimientos de la cuenta de un cliente, con el saldo acumulado */
create or replace function adm_cuenta_cliente(p_generador bigint)
returns table (fecha date, tipo text, comprobante text, ref_id bigint, debe numeric, haber numeric, saldo numeric, detalle text)
language sql stable security invoker set search_path = public as $$
  with m as (
    select f.fecha, 'factura'::text as tipo, f.tipo_cbte, f.punto_venta, f.numero, f.id as ref_id, f.total as debe, 0::numeric as haber,
      'Vence ' || to_char(f.vencimiento_pago, 'DD/MM/YYYY') as detalle, f.creado
    from adm_facturas f where f.generador_id = p_generador and f.estado = 'autorizada' and f.tipo_cbte in (1, 6, 11) and f.ambiente = fact_ambiente_actual()
    union all
    select f.fecha, 'nota_credito', f.tipo_cbte, f.punto_venta, f.numero, f.id, 0, f.total, 'Anula la factura ' ||
      coalesce((select lpad(a.punto_venta::text, 5, '0') || '-' || lpad(a.numero::text, 8, '0') from adm_facturas a where a.id = f.factura_asociada_id), ''), f.creado
    from adm_facturas f where f.generador_id = p_generador and f.estado = 'autorizada' and f.tipo_cbte in (3, 8, 13) and f.ambiente = fact_ambiente_actual()
    union all
    select c.fecha, 'recibo', null, c.punto_venta, c.numero, c.id, 0, c.total,
      nullif(concat_ws(' · ', (select string_agg(distinct v.medio, ', ') from adm_cobro_valores v where v.cobro_id = c.id),
        case when exists (select 1 from adm_cobro_retenciones r where r.cobro_id = c.id) then 'con retenciones' end), ''), c.creado
    from adm_cobros c where c.generador_id = p_generador and not c.anulado and c.ambiente = fact_ambiente_actual()
  )
  select m.fecha, m.tipo,
    case m.tipo when 'recibo' then 'Recibo ' else
      case m.tipo_cbte when 1 then 'Factura A ' when 6 then 'Factura B ' when 11 then 'Factura C '
                       when 3 then 'Nota de crédito A ' when 8 then 'Nota de crédito B ' else 'Nota de crédito C ' end end
      || lpad(m.punto_venta::text, case m.tipo when 'recibo' then 4 else 5 end, '0') || '-' || lpad(m.numero::text, 8, '0'),
    m.ref_id, m.debe, m.haber,
    sum(m.debe - m.haber) over (order by m.fecha, m.creado, m.ref_id rows between unbounded preceding and current row),
    m.detalle
  from m order by m.fecha, m.creado, m.ref_id
$$;

-- ---------------------------------------------------------------------
-- Registrar, imputar y anular (los recibos se cargan solo por acá)
-- ---------------------------------------------------------------------
/** Registra un cobro y devuelve el recibo.
    p = { generador_id, fecha, notas, valores: [{medio, banco, referencia, fecha_pago, importe}],
          retenciones: [{tipo, jurisdiccion, certificado, importe}], imputaciones: [{factura_id, importe}] } */
create or replace function adm_registrar_cobro(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_gen bigint := (p->>'generador_id')::bigint;
  v_fecha date := coalesce((p->>'fecha')::date, hoy_ar());
  v_pv int; v_num bigint; v_id bigint; v_total numeric := 0; v_imp numeric := 0; r jsonb; v_saldo numeric;
begin
  if not adm_edita() then raise exception 'Tu usuario no puede registrar cobros.'; end if;
  if v_gen is null or not exists (select 1 from generadores where id = v_gen) then raise exception 'Falta el cliente.'; end if;
  select coalesce(sum((x->>'importe')::numeric), 0) into v_total from jsonb_array_elements(coalesce(p->'valores', '[]')) x;
  v_total := v_total + coalesce((select sum((x->>'importe')::numeric) from jsonb_array_elements(coalesce(p->'retenciones', '[]')) x), 0);
  select coalesce(sum((x->>'importe')::numeric), 0) into v_imp from jsonb_array_elements(coalesce(p->'imputaciones', '[]')) x;
  if v_total <= 0 then raise exception 'El cobro no tiene importe.'; end if;
  if v_imp > v_total + 0.005 then raise exception 'Se imputa más de lo que se cobró.'; end if;

  perform pg_advisory_xact_lock(hashtext('adm_recibos'));
  v_pv := coalesce(nullif((select valor from parametros where clave = 'cob_recibo_punto_venta'), '')::int, 1);
  select greatest(coalesce(max(numero), 0) + 1, coalesce(nullif((select valor from parametros where clave = 'cob_recibo_desde'), '')::bigint, 1))
    into v_num from adm_cobros where punto_venta = v_pv;
  insert into adm_cobros (generador_id, fecha, punto_venta, numero, total, ambiente, notas)
    values (v_gen, v_fecha, v_pv, v_num, round(v_total, 2), fact_ambiente_actual(), nullif(trim(p->>'notas'), ''))
    returning id into v_id;
  insert into adm_cobro_valores (cobro_id, medio, banco, referencia, fecha_pago, importe)
    select v_id, x->>'medio', nullif(trim(x->>'banco'), ''), nullif(trim(x->>'referencia'), ''), nullif(x->>'fecha_pago', '')::date, round((x->>'importe')::numeric, 2)
    from jsonb_array_elements(coalesce(p->'valores', '[]')) x where (x->>'importe')::numeric > 0;
  insert into adm_cobro_retenciones (cobro_id, tipo, jurisdiccion, certificado, importe)
    select v_id, x->>'tipo', nullif(trim(x->>'jurisdiccion'), ''), nullif(trim(x->>'certificado'), ''), round((x->>'importe')::numeric, 2)
    from jsonb_array_elements(coalesce(p->'retenciones', '[]')) x where (x->>'importe')::numeric > 0;
  for r in select * from jsonb_array_elements(coalesce(p->'imputaciones', '[]')) loop
    continue when coalesce((r->>'importe')::numeric, 0) <= 0;
    select saldo into v_saldo from adm_facturas_saldo where id = (r->>'factura_id')::bigint and generador_id = v_gen;
    if v_saldo is null then raise exception 'La factura % no es de este cliente o no está vigente.', r->>'factura_id'; end if;
    if (r->>'importe')::numeric > v_saldo + 0.005 then raise exception 'Se imputa más que el saldo de una factura (saldo $ %).', v_saldo; end if;
    insert into adm_cobro_facturas (cobro_id, factura_id, importe) values (v_id, (r->>'factura_id')::bigint, round((r->>'importe')::numeric, 2));
  end loop;
  return jsonb_build_object('id', v_id, 'punto_venta', v_pv, 'numero', v_num, 'total', round(v_total, 2));
end $$;

/** Aplica lo que el cliente tiene a cuenta a sus facturas pendientes, de la más vieja a la más nueva */
create or replace function adm_aplicar_a_cuenta(p_generador bigint) returns numeric
language plpgsql security definer set search_path = public as $$
declare c record; f record; v_libre numeric; v_aplica numeric; v_total numeric := 0;
begin
  if not adm_edita() then raise exception 'Tu usuario no puede imputar cobros.'; end if;
  for c in select id, a_cuenta from adm_cobros_vista where generador_id = p_generador and not anulado and a_cuenta > 0.005 order by fecha, id loop
    v_libre := c.a_cuenta;
    for f in select id, saldo from adm_facturas_saldo where generador_id = p_generador and saldo > 0.005 order by vencimiento_pago nulls last, fecha, id loop
      exit when v_libre <= 0.005;
      v_aplica := least(v_libre, f.saldo);
      insert into adm_cobro_facturas (cobro_id, factura_id, importe) values (c.id, f.id, v_aplica)
        on conflict (cobro_id, factura_id) do update set importe = adm_cobro_facturas.importe + excluded.importe;
      v_libre := v_libre - v_aplica; v_total := v_total + v_aplica;
    end loop;
  end loop;
  return v_total;
end $$;

create or replace function adm_anular_cobro(p_id bigint, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not adm_edita() then raise exception 'Tu usuario no puede anular recibos.'; end if;
  update adm_cobros set anulado = true, anulado_motivo = trim(p_motivo), anulado_por = auth.uid() where id = p_id;
  if not found then raise exception 'No existe el recibo.'; end if;
end $$;

-- Lo que el cliente ve en el portal (sus liquidaciones y recibos), sin abrirle las tablas de Serco
create or replace function adm_mis_liquidaciones() returns setof bigint language sql stable security definer set search_path = public as $$
  select id from adm_liquidaciones where generador_id in (select mis_generadores())
$$;
create or replace function adm_mis_cobros() returns setof bigint language sql stable security definer set search_path = public as $$
  select id from adm_cobros where generador_id in (select mis_generadores()) and ambiente = 'produccion'
$$;

/** Clientes con facturas vencidas a los que corresponde mandar el aviso (lo usa la función "avisos") */
create or replace view adm_cobranza_por_avisar as
  select c.generador_id, c.nombre, c.email, c.vencido, c.dias_mas_vieja, c.ultimo_aviso
  from adm_cuenta_clientes c
  where c.vencido > 0.01 and fact_ambiente_actual() = 'produccion'
    and (c.ultimo_aviso is null or c.ultimo_aviso < now() - make_interval(days => greatest(coalesce(nullif((select valor from parametros where clave = 'cob_aviso_cada_dias'), '')::int, 7), 1)));
revoke all on adm_cobranza_por_avisar from anon, authenticated;

-- ---------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------
do $$ declare t text;
begin
  foreach t in array array['adm_cobros', 'adm_cobro_valores', 'adm_cobro_retenciones', 'adm_cobro_facturas', 'adm_avisos_cobranza'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_ver', t);
    execute format('create policy %I on %I for select using ((select adm_lee()))', t || '_ver', t);
    execute format('revoke all on %I from anon', t);
    execute format('revoke insert, update, delete on %I from authenticated', t);   -- se cargan con las funciones de arriba
    execute format('grant select on %I to authenticated', t);
  end loop;
end $$;
-- Portal del cliente: sus facturas, el detalle de sus liquidaciones y sus recibos.
-- Solo los de producción: lo que Serco prueba en homologación no lo ve el cliente.
drop policy if exists adm_facturas_portal on adm_facturas;
create policy adm_facturas_portal on adm_facturas for select using (generador_id in (select mis_generadores()) and ambiente = 'produccion');
drop policy if exists adm_liquidacion_items_portal on adm_liquidacion_items;
create policy adm_liquidacion_items_portal on adm_liquidacion_items for select using (liquidacion_id in (select adm_mis_liquidaciones()));
drop policy if exists adm_cobros_portal on adm_cobros;
create policy adm_cobros_portal on adm_cobros for select using (generador_id in (select mis_generadores()) and ambiente = 'produccion');
drop policy if exists adm_cobro_valores_portal on adm_cobro_valores;
create policy adm_cobro_valores_portal on adm_cobro_valores for select using (cobro_id in (select adm_mis_cobros()));
drop policy if exists adm_cobro_retenciones_portal on adm_cobro_retenciones;
create policy adm_cobro_retenciones_portal on adm_cobro_retenciones for select using (cobro_id in (select adm_mis_cobros()));
drop policy if exists adm_cobro_facturas_portal on adm_cobro_facturas;
create policy adm_cobro_facturas_portal on adm_cobro_facturas for select using (cobro_id in (select adm_mis_cobros()));
-- y los datos de Serco que salen impresos en la factura y el recibo
drop policy if exists parametros_portal on parametros;
create policy parametros_portal on parametros for select using ((select es_cliente()) and (clave like 'fact\_%' or clave in ('cob_recibo_punto_venta', 'cob_datos_pago')));

grant select on adm_facturas_saldo, adm_cobros_vista, adm_cuenta_clientes to authenticated;
revoke all on adm_facturas_saldo, adm_cobros_vista, adm_cuenta_clientes from anon;
revoke execute on function adm_registrar_cobro(jsonb), adm_aplicar_a_cuenta(bigint), adm_anular_cobro(bigint, text), adm_cuenta_cliente(bigint),
  adm_mis_liquidaciones(), adm_mis_cobros() from public, anon;
grant execute on function adm_registrar_cobro(jsonb), adm_aplicar_a_cuenta(bigint), adm_anular_cobro(bigint, text), adm_cuenta_cliente(bigint),
  adm_mis_liquidaciones(), adm_mis_cobros() to authenticated;

-- ---------------------------------------------------------------------
-- Tarea programada: aviso de vencidas, de lunes a viernes a las 9:30 de Argentina (12:30 UTC).
-- Solo manda si el parámetro cob_aviso_vencidas es "si" y la facturación está en producción.
-- ---------------------------------------------------------------------
do $do$
begin
  if to_regnamespace('cron') is null or to_regnamespace('net') is null then
    raise notice 'Falta activar pg_cron y pg_net: no se programó el aviso de facturas vencidas.';
  elsif to_regclass('vault.decrypted_secrets') is null
     or not exists (select 1 from vault.decrypted_secrets where name = 'project_url')
     or not exists (select 1 from vault.decrypted_secrets where name = 'service_role_key') then
    raise notice 'Faltan los secretos project_url y service_role_key en el Vault: no se programó el aviso de facturas vencidas.';
  else
    perform cron.schedule('cobranzas-vencidas', '30 12 * * 1-5', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/avisos',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')),
        body := '{"solo":"cobranzas"}'::jsonb,
        timeout_milliseconds := 60000)
    $job$);
    raise notice 'Programado: cobranzas-vencidas, de lunes a viernes a las 9:30 (solo manda con cob_aviso_vencidas = si).';
  end if;
end $do$;
