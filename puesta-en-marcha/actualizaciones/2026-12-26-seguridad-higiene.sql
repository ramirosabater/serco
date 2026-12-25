-- =====================================================================
-- Gestión Serco · Módulo de seguridad e higiene
--
--  Personal (con los choferes de la flota) · EPP: entregas con la constancia de la Res. SRT 299/11 y recambios ·
--  Capacitaciones con asistencia y temas que se repiten · Accidentes, incidentes y derrames con su investigación ·
--  Exámenes médicos (aptos) y seguros (ART, vida…) · Inspecciones con lista de control y hallazgos ·
--  Elementos con vencimiento: matafuegos (carga y prueba hidráulica), kits antiderrame, botiquines.
--  Lo cargan el técnico externo (usuario con solo este módulo) y administración.
-- Se puede correr más de una vez. Necesita la actualización de mantenimiento (módulos por usuario).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Módulo y permisos
-- ---------------------------------------------------------------------
alter table perfiles drop constraint if exists perfiles_modulos_validos;
alter table perfiles add constraint perfiles_modulos_validos check (modulos <@ array['residuos', 'mantenimiento', 'administracion', 'seguridad']::text[]);
create or replace function syh_lee() returns boolean language sql stable set search_path = public as $$ select tiene_modulo('seguridad') $$;
create or replace function syh_edita() returns boolean language sql stable set search_path = public as $$
  select tiene_modulo('seguridad') and coalesce(mi_rol() in ('admin', 'operador'), false) $$;

create or replace function hoy_ar() returns date language sql stable as $$ select (now() at time zone 'America/Argentina/Buenos_Aires')::date $$;

insert into parametros (clave, valor, descripcion) values
  ('syh_aviso_dias', '30', 'Seguridad e higiene: con cuántos días de anticipación avisa lo que vence (exámenes, capacitaciones, matafuegos, seguros, EPP)'),
  ('syh_inicio_sin_accidentes', '', 'Seguridad e higiene: desde qué fecha se cuentan los días sin accidentes si no hay ninguno cargado (AAAA-MM-DD)')
on conflict (clave) do nothing;

-- ---------------------------------------------------------------------
-- Personal
-- ---------------------------------------------------------------------
create table if not exists syh_personas (
  id              bigint generated always as identity primary key,
  nombre          text not null,
  dni             text,
  cuil            text,
  puesto          text,
  sector          text not null default 'planta' check (sector in ('planta', 'transporte', 'taller', 'oficina', 'otro')),
  fecha_ingreso   date,
  chofer_id       bigint unique references choferes(id) on delete set null,
  telefono        text,
  email           text,
  talle_ropa      text,
  talle_calzado   text,
  activo          boolean not null default true,
  notas           text,
  creado          timestamptz not null default now()
);
create unique index if not exists syh_personas_dni on syh_personas (regexp_replace(dni, '\D', '', 'g')) where dni is not null and dni <> '';

-- ---------------------------------------------------------------------
-- EPP
-- ---------------------------------------------------------------------
create table if not exists syh_epp_elementos (       -- catálogo
  id               bigint generated always as identity primary key,
  nombre           text not null unique,
  vida_util_meses  int check (vida_util_meses > 0),  -- cada cuánto se cambia (vacío: cuando se rompe)
  certificacion    boolean not null default true,    -- si tiene que tener certificación
  activo           boolean not null default true
);
insert into syh_epp_elementos (nombre, vida_util_meses, certificacion) values
  ('Ropa de trabajo (camisa y pantalón)', 6, false), ('Botines de seguridad', 12, true), ('Casco', 24, true),
  ('Anteojos de seguridad', 6, true), ('Guantes de nitrilo', 1, true), ('Guantes de cuero', 3, true),
  ('Protector auditivo', 6, true), ('Semimáscara con filtros', 12, true), ('Filtros para semimáscara', 1, true),
  ('Mameluco descartable', null, true), ('Chaleco reflectivo', 12, true), ('Delantal de PVC', 6, true), ('Botas de PVC', 12, true),
  ('Campera de abrigo', 12, false)
on conflict (nombre) do nothing;

create table if not exists syh_epp_entregas (
  id          bigint generated always as identity primary key,
  persona_id  bigint not null references syh_personas(id),
  fecha       date not null,
  firmada     boolean not null default false,        -- la constancia firmada por el trabajador
  archivo     text,                                  -- escaneo de la constancia
  notas       text,
  creado_por  uuid default auth.uid() references perfiles(id) on delete set null,
  creado      timestamptz not null default now()
);
create table if not exists syh_epp_entrega_items (
  id              bigint generated always as identity primary key,
  entrega_id      bigint not null references syh_epp_entregas(id) on delete cascade,
  elemento_id     bigint not null references syh_epp_elementos(id),
  cantidad        int not null default 1 check (cantidad > 0),
  talle           text,
  marca           text,
  modelo          text,
  certificado     boolean,                          -- posee certificación (sí / no)
  recambio        date                              -- cuándo hay que cambiarlo (sale de la vida útil)
);
create or replace function syh_epp_recambio() returns trigger language plpgsql as $$
declare v_meses int; v_fecha date;
begin
  if new.recambio is null then
    select vida_util_meses into v_meses from syh_epp_elementos where id = new.elemento_id;
    select fecha into v_fecha from syh_epp_entregas where id = new.entrega_id;
    if v_meses is not null then new.recambio := (v_fecha + make_interval(months => v_meses))::date; end if;
  end if;
  return new;
end $$;
drop trigger if exists syh_epp_entrega_items_recambio on syh_epp_entrega_items;
create trigger syh_epp_entrega_items_recambio before insert on syh_epp_entrega_items for each row execute function syh_epp_recambio();

-- ---------------------------------------------------------------------
-- Capacitaciones
-- ---------------------------------------------------------------------
create table if not exists syh_temas (
  id          bigint generated always as identity primary key,
  nombre      text not null unique,
  cada_meses  int check (cada_meses > 0),          -- se repite cada… (vacío: una sola vez)
  sectores    text[] not null default '{}',         -- a quiénes les corresponde (vacío: a nadie en particular)
  activo      boolean not null default true
);
insert into syh_temas (nombre, cada_meses, sectores) values
  ('Manipulación de residuos peligrosos', 12, '{planta,transporte}'),
  ('Uso y cuidado de los EPP', 12, '{planta,transporte,taller}'),
  ('Plan de contingencia: derrames e incendios', 12, '{planta,transporte,taller,oficina}'),
  ('Uso de matafuegos', 12, '{planta,transporte,taller,oficina}'),
  ('Riesgo químico y hojas de seguridad', 12, '{planta,transporte}'),
  ('Transporte de mercancías peligrosas', 12, '{transporte}'),
  ('Manejo defensivo', 24, '{transporte}'),
  ('Primeros auxilios y RCP', 24, '{}'),
  ('Orden y limpieza', null, '{}'),
  ('Ergonomía y levantamiento de cargas', 24, '{planta,taller}')
on conflict (nombre) do nothing;

create table if not exists syh_capacitaciones (
  id           bigint generated always as identity primary key,
  tema_id      bigint not null references syh_temas(id),
  fecha        date not null,
  dictante     text,
  horas        numeric(5,1),
  lugar        text,
  contenido    text,
  archivo      text,                             -- planilla de asistencia firmada
  creado_por   uuid default auth.uid() references perfiles(id) on delete set null,
  creado       timestamptz not null default now()
);
create table if not exists syh_capacitacion_asistentes (
  capacitacion_id  bigint not null references syh_capacitaciones(id) on delete cascade,
  persona_id       bigint not null references syh_personas(id),
  aprobo           boolean,
  primary key (capacitacion_id, persona_id)
);

-- ---------------------------------------------------------------------
-- Accidentes, incidentes y derrames
-- ---------------------------------------------------------------------
create table if not exists syh_accidentes (
  id                 bigint generated always as identity primary key,
  fecha              date not null,
  hora               time,
  tipo               text not null check (tipo in ('accidente', 'in_itinere', 'incidente', 'casi_accidente', 'derrame', 'incendio', 'enfermedad_profesional')),
  persona_id         bigint references syh_personas(id),
  lugar              text,
  camion_id          bigint references camiones(id),
  manifiesto_id      bigint references manifiestos(id),
  descripcion        text not null,
  gravedad           text check (gravedad in ('sin_lesion', 'leve', 'moderada', 'grave', 'mortal')),
  lesion             text,
  parte_cuerpo       text,
  denuncia_art       boolean not null default false,
  nro_siniestro      text,
  dias_perdidos      int check (dias_perdidos >= 0),
  fecha_alta         date,
  avisos             text,                        -- a quién se avisó (autoridad ambiental, bomberos, cliente…)
  causas             text,                        -- investigación: por qué pasó
  acciones           text,                        -- qué se va a hacer para que no vuelva a pasar
  responsable        text,
  plazo              date,
  acciones_cumplidas boolean not null default false,
  estado             text not null default 'abierto' check (estado in ('abierto', 'en_investigacion', 'cerrado')),
  archivo            text,
  creado_por         uuid default auth.uid() references perfiles(id) on delete set null,
  creado             timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Exámenes médicos y seguros
-- ---------------------------------------------------------------------
create table if not exists syh_examenes (
  id             bigint generated always as identity primary key,
  persona_id     bigint not null references syh_personas(id),
  tipo           text not null check (tipo in ('preocupacional', 'periodico', 'egreso', 'retorno', 'cambio_tareas', 'otro')),
  fecha          date not null,
  resultado      text not null default 'apto' check (resultado in ('apto', 'apto_restricciones', 'no_apto', 'pendiente')),
  restricciones  text,
  vence          date,
  prestador      text,
  archivo        text,
  creado         timestamptz not null default now()
);
create table if not exists syh_seguros (
  id           bigint generated always as identity primary key,
  tipo         text not null check (tipo in ('art', 'vida_obligatorio', 'accidentes_personales', 'responsabilidad_civil', 'ambiental', 'otro')),
  aseguradora  text not null,
  poliza       text,
  desde        date,
  vence        date,
  archivo      text,
  notas        text,
  activo       boolean not null default true
);

-- ---------------------------------------------------------------------
-- Inspecciones
-- ---------------------------------------------------------------------
create table if not exists syh_checklists (
  id      bigint generated always as identity primary key,
  nombre  text not null unique,
  para    text not null default 'planta' check (para in ('planta', 'camion', 'otro')),
  items   text[] not null,
  activo  boolean not null default true
);
insert into syh_checklists (nombre, para, items) values
  ('Recorrida de planta', 'planta', array[
    'Orden y limpieza de pasillos y salidas', 'Salidas de emergencia libres y señalizadas', 'Matafuegos en su lugar, cargados y con la tarjeta al día',
    'Kit antiderrame completo', 'Botiquín completo', 'Ducha y lavaojos funcionando', 'Iluminación y luces de emergencia',
    'Tablero eléctrico cerrado y señalizado', 'Personal usando los EPP', 'Hojas de seguridad a mano']),
  ('Depósito de residuos peligrosos', 'planta', array[
    'Residuos rotulados con la corriente y la fecha', 'Contenedores cerrados y en buen estado', 'Batea o contención antiderrame sin pérdidas',
    'Separación de residuos incompatibles', 'Piso impermeable sin grietas', 'Ventilación', 'Señalización de riesgo', 'Capacidad de almacenamiento sin superar']),
  ('Camión', 'camion', array[
    'Matafuegos cargados y precintados', 'Kit antiderrame completo', 'Botiquín', 'Balizas, conos y cuñas',
    'Rombos y número ONU (placas de riesgo)', 'Ficha de intervención y hojas de seguridad', 'EPP del chofer',
    'Luces, frenos y neumáticos', 'Caja o carga sin pérdidas, sujeta y cerrada', 'Documentación del vehículo y del chofer'])
on conflict (nombre) do nothing;

create table if not exists syh_inspecciones (
  id            bigint generated always as identity primary key,
  checklist_id  bigint references syh_checklists(id),
  titulo        text not null,
  fecha         date not null,
  lugar         text,
  camion_id     bigint references camiones(id),
  inspector     text,
  observaciones text,
  archivo       text,
  creado_por    uuid default auth.uid() references perfiles(id) on delete set null,
  creado        timestamptz not null default now()
);
create table if not exists syh_inspeccion_items (
  id              bigint generated always as identity primary key,
  inspeccion_id   bigint not null references syh_inspecciones(id) on delete cascade,
  orden           int not null default 0,
  item            text not null,
  estado          text not null default 'ok' check (estado in ('ok', 'mal', 'na')),
  observacion     text,
  accion          text,                 -- qué hay que hacer (si está mal)
  plazo           date,
  resuelto        boolean not null default false,
  resuelto_fecha  date
);

-- ---------------------------------------------------------------------
-- Matafuegos, kits antiderrame y botiquines
-- ---------------------------------------------------------------------
create table if not exists syh_elementos (
  id              bigint generated always as identity primary key,
  tipo            text not null check (tipo in ('matafuego', 'kit_antiderrame', 'botiquin', 'lavaojos', 'otro')),
  codigo          text,                  -- número o chapa
  ubicacion       text,
  camion_id       bigint references camiones(id),
  agente          text,                  -- matafuego: ABC, CO2, AFFF…
  capacidad       text,                  -- 5 kg, 10 kg…
  vence           date,                  -- matafuego: carga; kit o botiquín: reposición
  vence_ph        date,                  -- matafuego: prueba hidráulica
  ultimo_control  date,
  proveedor       text,
  activo          boolean not null default true,
  notas           text
);

-- ---------------------------------------------------------------------
-- Historial
-- ---------------------------------------------------------------------
do $$ declare t text;
begin
  foreach t in array array['syh_personas', 'syh_epp_elementos', 'syh_epp_entregas', 'syh_epp_entrega_items', 'syh_temas', 'syh_capacitaciones',
                           'syh_capacitacion_asistentes', 'syh_accidentes', 'syh_examenes', 'syh_seguros', 'syh_checklists', 'syh_inspecciones',
                           'syh_inspeccion_items', 'syh_elementos'] loop
    execute format('drop trigger if exists %I on %I', t || '_historial', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function registrar_historial()', t || '_historial', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Vistas
-- ---------------------------------------------------------------------
/** Último EPP entregado de cada elemento a cada persona, con su recambio */
create or replace view syh_epp_vigente with (security_invoker = true) as
  select distinct on (e.persona_id, i.elemento_id) e.persona_id, p.nombre as persona, p.activo as persona_activa, i.elemento_id, el.nombre as elemento,
    e.fecha as entregado, i.cantidad, i.talle, i.recambio, e.id as entrega_id
  from syh_epp_entrega_items i join syh_epp_entregas e on e.id = i.entrega_id join syh_personas p on p.id = e.persona_id join syh_epp_elementos el on el.id = i.elemento_id
  order by e.persona_id, i.elemento_id, e.fecha desc, e.id desc;

/** Cada persona activa con cada tema que le corresponde por su sector: cuándo la hizo y cuándo vence */
create or replace view syh_capacitacion_estado with (security_invoker = true) as
  select p.id as persona_id, p.nombre as persona, p.sector, t.id as tema_id, t.nombre as tema, t.cada_meses,
    u.ultima, case when u.ultima is not null and t.cada_meses is not null then (u.ultima + make_interval(months => t.cada_meses))::date end as vence
  from syh_personas p join syh_temas t on t.activo and p.sector = any(t.sectores)
  left join lateral (select max(c.fecha) as ultima from syh_capacitacion_asistentes a join syh_capacitaciones c on c.id = a.capacitacion_id
                     where a.persona_id = p.id and c.tema_id = t.id and a.aprobo is distinct from false) u on true
  where p.activo;

/** Todo lo que vence, en una lista: para el tablero */
create or replace view syh_vencimientos with (security_invoker = true) as
  with lim as (select coalesce(nullif((select valor from parametros where clave = 'syh_aviso_dias'), '')::int, 30) as dias),
  v as (
    select 'examen'::text as tipo, p.id as ref_id, p.nombre,
      'Examen ' || case x.tipo when 'preocupacional' then 'preocupacional' when 'periodico' then 'periódico' when 'egreso' then 'de egreso'
                               when 'retorno' then 'de retorno al trabajo' when 'cambio_tareas' then 'por cambio de tareas' else 'médico' end as detalle,
      x.vence, '/seguridad/personal/' || p.id as link
    from syh_personas p join lateral (select * from syh_examenes e where e.persona_id = p.id order by e.fecha desc, e.id desc limit 1) x on true
    where p.activo and x.vence is not null
    union all
    select 'examen', p.id, p.nombre, 'Sin examen médico cargado', null, '/seguridad/personal/' || p.id
    from syh_personas p where p.activo and not exists (select 1 from syh_examenes e where e.persona_id = p.id)
    union all
    select 'capacitacion', persona_id, persona, tema, coalesce(vence, case when ultima is null then date '1900-01-01' end), '/seguridad/personal/' || persona_id
    from syh_capacitacion_estado where vence is not null or ultima is null
    union all
    select 'epp', persona_id, persona, elemento, recambio, '/seguridad/personal/' || persona_id from syh_epp_vigente where persona_activa and recambio is not null
    union all
    select 'seguro', id, aseguradora, case tipo when 'art' then 'ART' when 'vida_obligatorio' then 'Seguro de vida obligatorio' when 'accidentes_personales' then 'Accidentes personales'
      when 'responsabilidad_civil' then 'Responsabilidad civil' when 'ambiental' then 'Seguro ambiental' else 'Seguro' end || coalesce(' · póliza ' || poliza, ''), vence, '/seguridad/salud'
    from syh_seguros where activo and vence is not null
    union all
    select 'elemento', e.id, case e.tipo when 'matafuego' then 'Matafuego' when 'kit_antiderrame' then 'Kit antiderrame' when 'botiquin' then 'Botiquín'
      when 'lavaojos' then 'Lavaojos' else 'Elemento' end || coalesce(' Nº ' || e.codigo, ''),
      concat_ws(' · ', coalesce(e.ubicacion, 'camión ' || c.patente), case when e.tipo = 'matafuego' then 'carga' else 'reposición' end), e.vence, '/seguridad/elementos'
    from syh_elementos e left join camiones c on c.id = e.camion_id where e.activo and e.vence is not null
    union all
    select 'elemento', e.id, 'Matafuego' || coalesce(' Nº ' || e.codigo, ''), concat_ws(' · ', coalesce(e.ubicacion, 'camión ' || c.patente), 'prueba hidráulica'), e.vence_ph, '/seguridad/elementos'
    from syh_elementos e left join camiones c on c.id = e.camion_id where e.activo and e.vence_ph is not null
    union all
    select 'accion', a.id, initcap(replace(a.tipo, '_', ' ')) || ' del ' || to_char(a.fecha, 'DD/MM/YYYY'), coalesce(a.acciones, 'Acciones correctivas'), a.plazo, '/seguridad/accidentes/' || a.id
    from syh_accidentes a where a.plazo is not null and not a.acciones_cumplidas
    union all
    select 'hallazgo', i.id, s.titulo || ' del ' || to_char(s.fecha, 'DD/MM/YYYY'), i.item || coalesce(': ' || i.accion, ''), coalesce(i.plazo, s.fecha), '/seguridad/inspecciones/' || s.id
    from syh_inspeccion_items i join syh_inspecciones s on s.id = i.inspeccion_id where i.estado = 'mal' and not i.resuelto
  )
  select v.tipo, v.ref_id, v.nombre, v.detalle, case when v.vence = date '1900-01-01' then null else v.vence end as vence,
    case when v.vence is null or v.vence = date '1900-01-01' then null else v.vence - hoy_ar() end as dias,
    case when v.vence is null or v.vence = date '1900-01-01' then 'sin_cargar' when v.vence < hoy_ar() then 'vencido'
         when v.vence <= hoy_ar() + (select dias from lim) then 'por_vencer' else 'al_dia' end as estado,
    v.link
  from v;

-- ---------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------
do $$ declare t text;
begin
  foreach t in array array['syh_personas', 'syh_epp_elementos', 'syh_epp_entregas', 'syh_epp_entrega_items', 'syh_temas', 'syh_capacitaciones',
                           'syh_capacitacion_asistentes', 'syh_accidentes', 'syh_examenes', 'syh_seguros', 'syh_checklists', 'syh_inspecciones',
                           'syh_inspeccion_items', 'syh_elementos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_ver', t);
    execute format('drop policy if exists %I on %I', t || '_cargar', t);
    execute format('create policy %I on %I for select using ((select syh_lee()))', t || '_ver', t);
    execute format('create policy %I on %I for all using ((select syh_edita())) with check ((select syh_edita()))', t || '_cargar', t);
    execute format('revoke all on %I from anon', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;
grant select on syh_epp_vigente, syh_capacitacion_estado, syh_vencimientos to authenticated;
revoke all on syh_epp_vigente, syh_capacitacion_estado, syh_vencimientos from anon;

-- Los escaneos de seguridad e higiene (exámenes médicos, constancias) solo los abre quien entra al módulo
create or replace function puede_ver_archivo(p_usuario uuid, p_ruta text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p_ruta like 'seguridad/%' then p.rol = 'admin' or (p.rol in ('operador', 'consulta') and 'seguridad' = any(p.modulos))
      when p.rol in ('admin', 'operador', 'consulta') then true
      when p.rol = 'cliente' then
        exists (select 1 from manifiestos m join perfil_generadores pg on pg.generador_id = m.generador_id
                where pg.perfil_id = p.id and m.escaneo = p_ruta)
        or exists (select 1 from certificados c join manifiesto_items i on i.certificado_id = c.id
                   join manifiestos m on m.id = i.manifiesto_id join perfil_generadores pg on pg.generador_id = m.generador_id
                   where pg.perfil_id = p.id and c.archivo = p_ruta)
      else false end
    from perfiles p where p.id = p_usuario and p.activo), false)
$$;
revoke execute on function puede_ver_archivo(uuid, text) from public, anon, authenticated;
grant execute on function puede_ver_archivo(uuid, text) to service_role;
