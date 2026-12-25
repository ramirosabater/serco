-- =====================================================================
-- Gestión Serco · Residuos: programación de retiros
--
--  Lo que pasa antes del paso 1 (emitir el manifiesto):
--   · el cliente pide un retiro (llama o escribe y lo carga la oficina, o lo pide desde el portal);
--   · se le pone fecha, camión y chofer (queda "programado") y se ordena la hoja de ruta del día;
--   · al emitir el manifiesto de ese cliente, el retiro queda "con manifiesto" (se enlaza solo).
--  Clientes con frecuencia fija (cada 7, 15, 30 días…): el sistema propone el retiro cuando le toca.
-- Se puede correr más de una vez.
-- =====================================================================

insert into parametros (clave, valor, descripcion) values
  ('mails_pedidos_retiro', '', 'Retiros: mails de Serco que reciben el aviso cuando un cliente pide un retiro desde el portal'),
  ('ret_origen_ruta', '', 'Retiros: dirección de salida de los camiones, para armar el recorrido en Google Maps')
on conflict (clave) do nothing;

create table if not exists retiros_frecuencias (
  id            bigint generated always as identity primary key,
  generador_id  bigint not null references generadores(id) on delete cascade,
  direccion     text,
  cada_dias     int not null check (cada_dias between 1 and 365),
  proxima       date not null,                 -- cuándo le toca el próximo retiro (se corre sola con cada retiro)
  previstos     jsonb not null default '[]',   -- [{corriente_id, um}]
  notas         text,
  activo        boolean not null default true,
  creado        timestamptz not null default now()
);

create table if not exists retiros (
  id               bigint generated always as identity primary key,
  generador_id     bigint not null references generadores(id),
  direccion        text,
  fecha            date,                       -- vacía: pedido sin fecha todavía
  franja           text not null default 'todo_el_dia' check (franja in ('manana', 'tarde', 'todo_el_dia')),
  estado           text not null default 'pedido' check (estado in ('pedido', 'programado', 'hecho', 'cancelado', 'no_realizado')),
  origen           text not null default 'oficina' check (origen in ('oficina', 'portal', 'frecuencia')),
  frecuencia_id    bigint references retiros_frecuencias(id) on delete set null,
  camion_id        bigint references camiones(id),
  chofer_id        bigint references choferes(id),
  orden            int,                        -- orden en la hoja de ruta del día
  previstos        jsonb not null default '[]',   -- [{corriente_id, um, cantidad}] lo que se espera retirar
  contenedores     text,                       -- qué contenedores llevar o cambiar
  contacto         text,
  telefono         text,
  fecha_deseada    date,                       -- la que pidió el cliente
  observaciones    text,                       -- del cliente (horario, acceso…)
  notas            text,                       -- internas de Serco
  motivo           text,                       -- por qué se canceló o no se hizo
  manifiesto_id    bigint unique references manifiestos(id) on delete set null,
  avisado_cliente  timestamptz,                -- cuándo se le confirmó la fecha por mail
  pedido_por       uuid default auth.uid() references perfiles(id) on delete set null,
  creado           timestamptz not null default now(),
  modificado       timestamptz
);
create index if not exists retiros_fecha on retiros (fecha, camion_id, orden) where estado in ('pedido', 'programado', 'hecho');
create index if not exists retiros_generador on retiros (generador_id, estado);
create index if not exists retiros_frecuencias_generador on retiros_frecuencias (generador_id) where activo;

-- ---------------------------------------------------------------------
-- Reglas
-- ---------------------------------------------------------------------
/** El cliente solo pide (y puede cancelar lo que pidió mientras no tenga fecha). En Serco, con fecha pasa a programado. */
create or replace function retiro_antes() returns trigger language plpgsql security definer set search_path = public as $$
declare v_motivo text;
begin
  if es_cliente() then
    if tg_op = 'INSERT' then
      if new.generador_id not in (select mis_generadores()) then raise exception 'No podés pedir retiros para otra empresa.'; end if;
      new.estado := 'pedido'; new.origen := 'portal'; new.fecha := null; new.camion_id := null; new.chofer_id := null;
      new.orden := null; new.notas := null; new.manifiesto_id := null; new.frecuencia_id := null; new.avisado_cliente := null;
      new.pedido_por := auth.uid(); new.creado := now();
      return new;
    end if;
    if tg_op = 'DELETE' then raise exception 'Un pedido no se borra: se cancela.'; end if;
    if old.estado <> 'pedido' or new.estado <> 'cancelado' then raise exception 'El retiro ya está programado: para cambiarlo, comunicate con Serco.'; end if;
    -- solo cambia el estado y el motivo
    v_motivo := coalesce(nullif(trim(new.motivo), ''), 'Cancelado por el cliente');
    new := old; new.estado := 'cancelado'; new.motivo := v_motivo; new.modificado := now();
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.manifiesto_id is not null then raise exception 'El retiro ya tiene manifiesto: no se borra.'; end if;
    return old;
  end if;
  if new.estado = 'pedido' and new.fecha is not null then new.estado := 'programado'; end if;
  if new.estado = 'programado' and new.fecha is null then new.estado := 'pedido'; end if;
  if new.estado in ('cancelado', 'no_realizado') and new.manifiesto_id is not null then
    raise exception 'El retiro tiene el manifiesto emitido: primero hay que anular el manifiesto.';
  end if;
  if tg_op = 'UPDATE' then new.modificado := now(); end if;
  return new;
end $$;
drop trigger if exists retiros_antes on retiros;
create trigger retiros_antes before insert or update or delete on retiros for each row execute function retiro_antes();

/** Al emitir un manifiesto: se enlaza con el retiro programado de ese cliente (±2 días) y se corre la frecuencia.
    Al anularlo: el retiro vuelve a programado. */
create or replace function retiro_manifiesto() returns trigger language plpgsql security definer set search_path = public as $$
declare v_ret bigint;
begin
  if new.viaje_id is not null or new.generador_id is null then return new; end if;   -- los formularios de viaje no son retiros
  if tg_op = 'INSERT' and not new.anulado then
    select id into v_ret from retiros
      where generador_id = new.generador_id and estado = 'programado' and manifiesto_id is null and fecha between new.fecha - 2 and new.fecha + 2
      order by abs(fecha - new.fecha), (direccion is not distinct from new.direccion_retiro) desc, id limit 1;
    if v_ret is not null then update retiros set manifiesto_id = new.id, estado = 'hecho' where id = v_ret; end if;
    update retiros_frecuencias set proxima = greatest(proxima, new.fecha + cada_dias)
      where generador_id = new.generador_id and activo and (direccion is null or new.direccion_retiro is null or direccion = new.direccion_retiro);
  elsif tg_op = 'UPDATE' and new.anulado and not old.anulado then
    update retiros set manifiesto_id = null, estado = case when fecha is null then 'pedido' else 'programado' end where manifiesto_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists manifiestos_retiro on manifiestos;
create trigger manifiestos_retiro after insert or update of anulado on manifiestos for each row execute function retiro_manifiesto();

/** Enlazar a mano un retiro con un manifiesto (desde "Emitir" en la programación) */
create or replace function retiro_vincular(p_retiro bigint, p_manifiesto bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not puede_editar() then raise exception 'Tu usuario no puede cambiar retiros.'; end if;
  update retiros set manifiesto_id = null, estado = 'programado' where manifiesto_id = p_manifiesto and id <> p_retiro;
  update retiros set manifiesto_id = p_manifiesto, estado = 'hecho',
    fecha = coalesce(fecha, (select fecha from manifiestos where id = p_manifiesto)) where id = p_retiro;
end $$;

-- ---------------------------------------------------------------------
-- Vistas y propuestas
-- ---------------------------------------------------------------------
create or replace view retiros_vista with (security_invoker = true) as
  select r.*, g.nombre as cliente, g.cuit, coalesce(r.contacto, nullif(trim(concat_ws(' ', g.contacto_nombre, g.contacto_apellido)), '')) as contacto_ver,
    coalesce(r.telefono, g.celular, g.telefono) as telefono_ver, g.email as cliente_email,
    coalesce(r.direccion, g.direccion) as direccion_ver, g.ciudad,
    c.patente, ch.nombre as chofer, m.numero as manifiesto_numero, m.fecha as manifiesto_fecha,
    (select string_agg(co.codigo, ', ' order by co.codigo) from jsonb_array_elements(r.previstos) x join corrientes co on co.id = (x->>'corriente_id')::bigint) as corrientes
  from retiros r join generadores g on g.id = r.generador_id
  left join camiones c on c.id = r.camion_id left join choferes ch on ch.id = r.chofer_id left join manifiestos m on m.id = r.manifiesto_id;

/** Clientes con frecuencia fija a los que les toca retiro hasta esa fecha y no tienen uno pedido o programado */
create or replace function retiros_sugeridos(p_hasta date)
returns table (frecuencia_id bigint, generador_id bigint, cliente text, direccion text, proxima date, cada_dias int, ultimo_retiro date, previstos jsonb)
language sql stable security invoker set search_path = public as $$
  select f.id, f.generador_id, g.nombre, coalesce(f.direccion, g.direccion), f.proxima, f.cada_dias,
    (select max(m.fecha) from manifiestos m where m.generador_id = f.generador_id and not m.anulado and m.viaje_id is null), f.previstos
  from retiros_frecuencias f join generadores g on g.id = f.generador_id
  where f.activo and g.activo and f.proxima <= p_hasta
    and not exists (select 1 from retiros r where r.generador_id = f.generador_id and r.estado in ('pedido', 'programado')
                    and (f.direccion is null or r.direccion is null or r.direccion = f.direccion))
  order by f.proxima, g.nombre
$$;

-- ---------------------------------------------------------------------
-- Historial y permisos
-- ---------------------------------------------------------------------
do $$ declare t text;
begin
  foreach t in array array['retiros', 'retiros_frecuencias'] loop
    execute format('drop trigger if exists %I on %I', t || '_historial', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function registrar_historial()', t || '_historial', t);
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_ver', t);
    execute format('drop policy if exists %I on %I', t || '_cargar', t);
    execute format('create policy %I on %I for select using ((select es_interno()))', t || '_ver', t);
    execute format('create policy %I on %I for all using ((select puede_editar())) with check ((select puede_editar()))', t || '_cargar', t);
    execute format('revoke all on %I from anon', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;
-- Portal: el cliente ve y pide los retiros de su empresa (las reglas de arriba limitan lo que puede cambiar)
drop policy if exists retiros_portal_ver on retiros;
create policy retiros_portal_ver on retiros for select using (generador_id in (select mis_generadores()));
drop policy if exists retiros_portal_pedir on retiros;
create policy retiros_portal_pedir on retiros for insert with check (generador_id in (select mis_generadores()));
drop policy if exists retiros_portal_cancelar on retiros;
create policy retiros_portal_cancelar on retiros for update using (generador_id in (select mis_generadores()) and estado = 'pedido')
  with check (generador_id in (select mis_generadores()));
-- y sus direcciones de retiro, para elegir al pedir
drop policy if exists generador_direcciones_portal_ret on generador_direcciones;
create policy generador_direcciones_portal_ret on generador_direcciones for select using (generador_id in (select mis_generadores()));

grant select on retiros_vista to authenticated;
revoke all on retiros_vista from anon;
revoke execute on function retiro_vincular(bigint, bigint), retiros_sugeridos(date) from public, anon;
grant execute on function retiro_vincular(bigint, bigint), retiros_sugeridos(date) to authenticated;
