-- =====================================================================
-- Gestión Serco · Módulo de mantenimiento vehicular
--
--  - Módulos por usuario: perfiles.modulos ('residuos', 'mantenimiento'). Los administradores entran a todos.
--    Después del ingreso, una pantalla muestra los módulos a los que entra cada uno.
--  - Vehículos (camiones de la flota y livianos), plan de service por km o por fecha, km y combustible,
--    órdenes de trabajo (preventivas y por fallas) con sus repuestos, stock de repuestos y proveedores.
--  - Al cerrar una orden, las tareas del plan que cubre quedan hechas con el km y la fecha de la orden.
--  - Todo queda en el historial (Logs del sistema).
-- Se puede correr más de una vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Módulos por usuario
-- ---------------------------------------------------------------------
alter table perfiles add column if not exists modulos text[] not null default '{residuos}';
do $$ begin
  alter table perfiles add constraint perfiles_modulos_validos check (modulos <@ array['residuos', 'mantenimiento']::text[]);
exception when duplicate_object then null; end $$;

/** ¿El usuario que llama entra a ese módulo? Los administradores, a todos; los clientes del portal, a ninguno de estos. */
create or replace function tiene_modulo(p_modulo text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where id = auth.uid() and activo and rol <> 'cliente'
                 and (rol = 'admin' or p_modulo = any(modulos)))
$$;
create or replace function mant_lee() returns boolean language sql stable set search_path = public as $$ select tiene_modulo('mantenimiento') $$;
create or replace function mant_edita() returns boolean language sql stable set search_path = public as $$
  select tiene_modulo('mantenimiento') and coalesce(mi_rol() in ('admin', 'operador'), false) $$;

insert into parametros (clave, valor, descripcion) values
  ('mant_aviso_km', '1000', 'Mantenimiento: avisar el service cuando falten estos km'),
  ('mant_aviso_dias', '15', 'Mantenimiento: avisar el service cuando falten estos días')
on conflict (clave) do nothing;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------
create table if not exists mant_proveedores (
  id         bigint generated always as identity primary key,
  nombre     text not null,
  cuit       text,
  rubro      text,                          -- taller, repuestos, gomería, combustible…
  telefono   text,
  email      text,
  notas      text,
  activo     boolean not null default true,
  creado     timestamptz not null default now()
);

create table if not exists mant_vehiculos (
  id          bigint generated always as identity primary key,
  camion_id   bigint unique references camiones(id) on delete set null,   -- si es un camión de la flota de residuos
  tipo        text not null default 'camion' check (tipo in ('camion', 'camioneta', 'auto', 'otro')),
  dominio     text not null unique,
  marca       text,
  modelo      text,
  anio        int check (anio between 1950 and 2100),
  combustible text not null default 'gasoil' check (combustible in ('gasoil', 'nafta', 'gnc', 'otro')),
  km_actual   int not null default 0 check (km_actual >= 0),
  km_fecha    date,
  activo      boolean not null default true,
  notas       text,
  creado      timestamptz not null default now()
);

create table if not exists mant_planes (               -- tareas de service: cada tantos km y/o cada tantos días
  id           bigint generated always as identity primary key,
  vehiculo_id  bigint not null references mant_vehiculos(id) on delete cascade,
  tarea        text not null,                          -- Cambio de aceite y filtros, frenos, correa…
  cada_km      int check (cada_km > 0),
  cada_dias    int check (cada_dias > 0),
  ultimo_km    int check (ultimo_km >= 0),
  ultima_fecha date,
  activo       boolean not null default true,
  notas        text,
  creado       timestamptz not null default now(),
  check (cada_km is not null or cada_dias is not null)
);

create table if not exists mant_lecturas (              -- km y cargas de combustible
  id           bigint generated always as identity primary key,
  vehiculo_id  bigint not null references mant_vehiculos(id) on delete cascade,
  fecha        date not null default current_date,
  km           int check (km >= 0),
  litros       numeric(10,2) check (litros > 0),
  importe      numeric(14,2) check (importe >= 0),
  proveedor_id bigint references mant_proveedores(id),
  notas        text,
  cargado_por  uuid default auth.uid() references perfiles(id) on delete set null,
  creado       timestamptz not null default now(),
  check (km is not null or litros is not null)
);

create table if not exists mant_repuestos (
  id           bigint generated always as identity primary key,
  codigo       text unique,
  descripcion  text not null,
  unidad       text not null default 'u',             -- u, l, kg, m…
  stock        numeric(12,2) not null default 0,
  stock_minimo numeric(12,2) not null default 0 check (stock_minimo >= 0),
  costo        numeric(14,2),                          -- último costo unitario
  ubicacion    text,
  activo       boolean not null default true,
  creado       timestamptz not null default now()
);

create table if not exists mant_compras (                -- entradas de repuestos al stock
  id             bigint generated always as identity primary key,
  fecha          date not null default current_date,
  repuesto_id    bigint not null references mant_repuestos(id),
  cantidad       numeric(12,2) not null check (cantidad > 0),
  costo_unitario numeric(14,2) check (costo_unitario >= 0),
  proveedor_id   bigint references mant_proveedores(id),
  factura        text,
  notas          text,
  creado         timestamptz not null default now()
);

create table if not exists mant_ordenes (                -- órdenes de trabajo
  id              bigint generated always as identity primary key,
  vehiculo_id     bigint not null references mant_vehiculos(id),
  tipo            text not null default 'correctivo' check (tipo in ('preventivo', 'correctivo')),
  estado          text not null default 'abierta' check (estado in ('abierta', 'en_curso', 'cerrada')),
  fecha           date not null default current_date,  -- apertura
  fecha_cierre    date,
  km              int check (km >= 0),
  falla           text,                                -- qué se rompió o qué pide el service
  trabajo         text,                                -- qué se hizo
  proveedor_id    bigint references mant_proveedores(id), -- taller externo (vacío = taller propio)
  costo_mano_obra numeric(14,2) not null default 0 check (costo_mano_obra >= 0),
  costo_externo   numeric(14,2) not null default 0 check (costo_externo >= 0), -- factura del taller externo
  factura         text,
  creado          timestamptz not null default now(),
  creado_por      uuid default auth.uid() references perfiles(id) on delete set null,
  check (estado <> 'cerrada' or fecha_cierre is not null)
);

create table if not exists mant_orden_planes (           -- qué tareas del plan cubre la orden
  orden_id bigint not null references mant_ordenes(id) on delete cascade,
  plan_id  bigint not null references mant_planes(id) on delete cascade,
  primary key (orden_id, plan_id)
);

create table if not exists mant_orden_repuestos (
  id             bigint generated always as identity primary key,
  orden_id       bigint not null references mant_ordenes(id) on delete cascade,
  repuesto_id    bigint not null references mant_repuestos(id),
  cantidad       numeric(12,2) not null check (cantidad > 0),
  costo_unitario numeric(14,2) check (costo_unitario >= 0)
);

create index if not exists mant_planes_vehiculo on mant_planes (vehiculo_id);
create index if not exists mant_lecturas_vehiculo on mant_lecturas (vehiculo_id, fecha desc);
create index if not exists mant_ordenes_vehiculo on mant_ordenes (vehiculo_id, fecha desc);
create index if not exists mant_ordenes_estado on mant_ordenes (estado) where estado <> 'cerrada';
create index if not exists mant_orden_repuestos_orden on mant_orden_repuestos (orden_id);
create index if not exists mant_compras_repuesto on mant_compras (repuesto_id, fecha desc);

-- ---------------------------------------------------------------------
-- Reglas
-- ---------------------------------------------------------------------
create or replace function mant_dominio_normal() returns trigger language plpgsql as $$
begin
  new.dominio := upper(regexp_replace(trim(new.dominio), '\s+', '', 'g'));
  if new.dominio = '' then raise exception 'Falta el dominio (patente) del vehículo.'; end if;
  return new;
end $$;
drop trigger if exists mant_vehiculos_dominio on mant_vehiculos;
create trigger mant_vehiculos_dominio before insert or update of dominio on mant_vehiculos
  for each row execute function mant_dominio_normal();

/** El km actual de un vehículo: el mayor de las lecturas y de las órdenes (y la fecha de esa lectura) */
create or replace function mant_recalcular_km(p_vehiculo bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_km int; v_fecha date;
begin
  select km, fecha into v_km, v_fecha from (
    select km, fecha from mant_lecturas where vehiculo_id = p_vehiculo and km is not null
    union all
    select km, coalesce(fecha_cierre, fecha) from mant_ordenes where vehiculo_id = p_vehiculo and km is not null
  ) x order by km desc, fecha desc limit 1;
  update mant_vehiculos set km_actual = greatest(coalesce(v_km, 0), 0), km_fecha = v_fecha where id = p_vehiculo
    and (km_actual is distinct from greatest(coalesce(v_km, 0), 0) or km_fecha is distinct from v_fecha);
end $$;
revoke execute on function mant_recalcular_km(bigint) from public, anon, authenticated;

create or replace function mant_km_despues() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform mant_recalcular_km(old.vehiculo_id); end if;
  if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or new.vehiculo_id <> old.vehiculo_id or new.km is distinct from old.km) then
    perform mant_recalcular_km(new.vehiculo_id);
  end if;
  return null;
end $$;
drop trigger if exists mant_lecturas_km on mant_lecturas;
create trigger mant_lecturas_km after insert or update or delete on mant_lecturas for each row execute function mant_km_despues();
drop trigger if exists mant_ordenes_km on mant_ordenes;
create trigger mant_ordenes_km after insert or update of km, vehiculo_id, fecha_cierre or delete on mant_ordenes for each row execute function mant_km_despues();

/** Al cerrar una orden: fecha de cierre y las tareas del plan que cubre quedan hechas con ese km y esa fecha */
create or replace function mant_orden_antes() returns trigger language plpgsql as $$
begin
  if new.estado = 'cerrada' and new.fecha_cierre is null then new.fecha_cierre := current_date; end if;
  if new.estado <> 'cerrada' then new.fecha_cierre := null; end if;
  if new.fecha_cierre is not null and new.fecha_cierre < new.fecha then
    raise exception 'La fecha de cierre (%) no puede ser anterior a la de apertura (%).', to_char(new.fecha_cierre, 'DD/MM/YYYY'), to_char(new.fecha, 'DD/MM/YYYY');
  end if;
  return new;
end $$;
drop trigger if exists mant_ordenes_antes on mant_ordenes;
create trigger mant_ordenes_antes before insert or update on mant_ordenes for each row execute function mant_orden_antes();

create or replace function mant_orden_cerrada() returns trigger language plpgsql security definer set search_path = public as $$
declare v_km int;
begin
  if new.estado = 'cerrada' and (tg_op = 'INSERT' or old.estado <> 'cerrada' or old.km is distinct from new.km or old.fecha_cierre is distinct from new.fecha_cierre) then
    v_km := coalesce(new.km, (select km_actual from mant_vehiculos where id = new.vehiculo_id));
    update mant_planes p set ultimo_km = v_km, ultima_fecha = new.fecha_cierre
      from mant_orden_planes op where op.orden_id = new.id and op.plan_id = p.id
        and (p.ultima_fecha is null or p.ultima_fecha <= new.fecha_cierre);
  end if;
  return null;
end $$;
drop trigger if exists mant_ordenes_cerrada on mant_ordenes;
create trigger mant_ordenes_cerrada after insert or update on mant_ordenes for each row execute function mant_orden_cerrada();

/** Si se agrega una tarea del plan a una orden ya cerrada, también queda hecha */
create or replace function mant_orden_plan_agregado() returns trigger language plpgsql security definer set search_path = public as $$
declare o mant_ordenes;
begin
  select * into o from mant_ordenes where id = new.orden_id;
  if o.estado = 'cerrada' then
    update mant_planes set ultimo_km = coalesce(o.km, (select km_actual from mant_vehiculos where id = o.vehiculo_id)), ultima_fecha = o.fecha_cierre
      where id = new.plan_id and (ultima_fecha is null or ultima_fecha <= o.fecha_cierre);
  end if;
  return null;
end $$;
drop trigger if exists mant_orden_planes_agregado on mant_orden_planes;
create trigger mant_orden_planes_agregado after insert on mant_orden_planes for each row execute function mant_orden_plan_agregado();

/** La tarea del plan tiene que ser del mismo vehículo que la orden */
create or replace function mant_orden_plan_valido() returns trigger language plpgsql as $$
begin
  if (select vehiculo_id from mant_planes where id = new.plan_id) <> (select vehiculo_id from mant_ordenes where id = new.orden_id) then
    raise exception 'Esa tarea del plan es de otro vehículo.';
  end if;
  return new;
end $$;
drop trigger if exists mant_orden_planes_valido on mant_orden_planes;
create trigger mant_orden_planes_valido before insert or update on mant_orden_planes for each row execute function mant_orden_plan_valido();

/** Stock: las compras suman, los repuestos usados en una orden restan */
create or replace function mant_stock() returns trigger language plpgsql security definer set search_path = public as $$
declare signo int := case when tg_table_name = 'mant_compras' then 1 else -1 end;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    update mant_repuestos set stock = stock - signo * old.cantidad where id = old.repuesto_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    update mant_repuestos set stock = stock + signo * new.cantidad,
      costo = case when signo = 1 and new.costo_unitario is not null then new.costo_unitario else costo end
      where id = new.repuesto_id;
  end if;
  return null;
end $$;
drop trigger if exists mant_compras_stock on mant_compras;
create trigger mant_compras_stock after insert or update or delete on mant_compras for each row execute function mant_stock();
drop trigger if exists mant_orden_repuestos_stock on mant_orden_repuestos;
create trigger mant_orden_repuestos_stock after insert or update or delete on mant_orden_repuestos for each row execute function mant_stock();

/** Un repuesto usado sin costo toma el último costo del repuesto */
create or replace function mant_orden_repuesto_costo() returns trigger language plpgsql as $$
begin
  if new.costo_unitario is null then new.costo_unitario := (select costo from mant_repuestos where id = new.repuesto_id); end if;
  return new;
end $$;
drop trigger if exists mant_orden_repuestos_costo on mant_orden_repuestos;
create trigger mant_orden_repuestos_costo before insert on mant_orden_repuestos for each row execute function mant_orden_repuesto_costo();

-- Historial (Logs del sistema)
do $$ declare t text;
begin
  foreach t in array array['mant_proveedores', 'mant_vehiculos', 'mant_planes', 'mant_lecturas', 'mant_repuestos', 'mant_compras', 'mant_ordenes', 'mant_orden_planes', 'mant_orden_repuestos'] loop
    execute format('drop trigger if exists %I on %I', t || '_historial', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function registrar_historial()', t || '_historial', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Vistas
-- ---------------------------------------------------------------------
create or replace view mant_planes_estado with (security_invoker = true) as
  select p.*, v.dominio, v.tipo as vehiculo_tipo, v.marca, v.modelo, v.km_actual, v.activo as vehiculo_activo,
    p.ultimo_km + p.cada_km as proximo_km,
    case when p.cada_km is not null and p.ultimo_km is not null then p.ultimo_km + p.cada_km - v.km_actual end as km_restantes,
    p.ultima_fecha + p.cada_dias as proxima_fecha,
    case when p.cada_dias is not null and p.ultima_fecha is not null then p.ultima_fecha + p.cada_dias - current_date end as dias_restantes,
    case
      when p.ultimo_km is null and p.ultima_fecha is null then 'sin_datos'
      when (p.cada_km is not null and p.ultimo_km is not null and p.ultimo_km + p.cada_km - v.km_actual <= 0)
        or (p.cada_dias is not null and p.ultima_fecha is not null and p.ultima_fecha + p.cada_dias - current_date <= 0) then 'vencido'
      when (p.cada_km is not null and p.ultimo_km is not null and p.ultimo_km + p.cada_km - v.km_actual <= parametro_int('mant_aviso_km', 1000))
        or (p.cada_dias is not null and p.ultima_fecha is not null and p.ultima_fecha + p.cada_dias - current_date <= parametro_int('mant_aviso_dias', 15)) then 'proximo'
      else 'al_dia'
    end as estado
  from mant_planes p join mant_vehiculos v on v.id = p.vehiculo_id
  where p.activo;

create or replace view mant_ordenes_vista with (security_invoker = true) as
  select o.*, v.dominio, v.tipo as vehiculo_tipo, v.marca, v.modelo, pr.nombre as taller,
    round(coalesce(r.repuestos, 0), 2) as costo_repuestos,
    round(coalesce(r.repuestos, 0), 2) + o.costo_mano_obra + o.costo_externo as costo_total,
    (select string_agg(pl.tarea, ' · ' order by pl.tarea) from mant_orden_planes op join mant_planes pl on pl.id = op.plan_id where op.orden_id = o.id) as tareas
  from mant_ordenes o
  join mant_vehiculos v on v.id = o.vehiculo_id
  left join mant_proveedores pr on pr.id = o.proveedor_id
  left join lateral (select sum(cantidad * coalesce(costo_unitario, 0)) as repuestos from mant_orden_repuestos where orden_id = o.id) r on true;

/** Gasto por vehículo y mes: repuestos, mano de obra, talleres y combustible */
create or replace view mant_gastos_mes with (security_invoker = true) as
  select vehiculo_id, mes, sum(repuestos) as repuestos, sum(mano_obra) as mano_obra, sum(externo) as externo,
         sum(combustible) as combustible, sum(litros) as litros,
         sum(repuestos + mano_obra + externo + combustible) as total
  from (
    select o.vehiculo_id, date_trunc('month', coalesce(o.fecha_cierre, o.fecha))::date as mes,
           o.costo_repuestos as repuestos, o.costo_mano_obra as mano_obra, o.costo_externo as externo, 0::numeric as combustible, 0::numeric as litros
    from mant_ordenes_vista o
    union all
    select l.vehiculo_id, date_trunc('month', l.fecha)::date, 0, 0, 0, coalesce(l.importe, 0), coalesce(l.litros, 0)
    from mant_lecturas l
  ) x group by vehiculo_id, mes;

-- ---------------------------------------------------------------------
-- Permisos: solo quien entra al módulo; cargan administradores y operadores
-- ---------------------------------------------------------------------
do $$ declare t text;
begin
  foreach t in array array['mant_proveedores', 'mant_vehiculos', 'mant_planes', 'mant_lecturas', 'mant_repuestos', 'mant_compras', 'mant_ordenes', 'mant_orden_planes', 'mant_orden_repuestos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_ver', t);
    execute format('drop policy if exists %I on %I', t || '_cargar', t);
    execute format('create policy %I on %I for select using ((select mant_lee()))', t || '_ver', t);
    execute format('create policy %I on %I for all using ((select mant_edita())) with check ((select mant_edita()))', t || '_cargar', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;
grant select on mant_planes_estado, mant_ordenes_vista, mant_gastos_mes to authenticated;
revoke all on mant_planes_estado, mant_ordenes_vista, mant_gastos_mes from anon;
