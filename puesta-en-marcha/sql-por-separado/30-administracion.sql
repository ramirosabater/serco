-- =====================================================================
-- Gestión Serco · Módulo de administración
--
--  Compras:     solicitud → aprobación (dueño o gerencia) → orden de compra → recepción → factura del proveedor → pago.
--               Lo recibido que es un repuesto de mantenimiento entra solo al stock.
--  Facturación: lista de precios (por kg o litro según corriente, por retiro, por contenedor y abono mensual;
--               general y especial por cliente) → liquidación por cliente y período con sus manifiestos
--               (un manifiesto no se liquida dos veces) → factura electrónica de ARCA (función "facturar").
--  Proveedores: la misma tabla que mantenimiento (mant_proveedores), con datos para pagar.
-- Se puede correr más de una vez. Necesita la actualización de mantenimiento (2026-12-25-mantenimiento.sql).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Módulo, permisos y parámetros
-- ---------------------------------------------------------------------
alter table perfiles drop constraint if exists perfiles_modulos_validos;
alter table perfiles add constraint perfiles_modulos_validos check (modulos <@ array['residuos', 'mantenimiento', 'administracion']::text[]);
alter table perfiles add column if not exists aprueba_compras boolean not null default false;

create or replace function adm_lee() returns boolean language sql stable set search_path = public as $$ select tiene_modulo('administracion') $$;
create or replace function adm_edita() returns boolean language sql stable set search_path = public as $$
  select tiene_modulo('administracion') and coalesce(mi_rol() in ('admin', 'operador'), false) $$;
/** Aprueba compras: los administradores y quien tenga tildado "aprueba compras" (dueño, gerencia) */
create or replace function adm_aprueba() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where id = auth.uid() and activo and tiene_modulo('administracion') and (rol = 'admin' or aprueba_compras))
$$;

insert into parametros (clave, valor, descripcion) values
  ('fact_razon_social', 'SERCO AMBIENTAL S.A.', 'Facturación: razón social de Serco (como figura en ARCA)'),
  ('fact_cuit', '', 'Facturación: CUIT de Serco, sin guiones'),
  ('fact_domicilio', '', 'Facturación: domicilio comercial de Serco'),
  ('fact_iibb', '', 'Facturación: número de ingresos brutos'),
  ('fact_inicio_actividades', '', 'Facturación: fecha de inicio de actividades (AAAA-MM-DD)'),
  ('fact_condicion_iva', 'RI', 'Facturación: condición de IVA de Serco (RI = responsable inscripto; MT = monotributo)'),
  ('fact_punto_venta', '', 'Facturación: punto de venta habilitado para factura electrónica (web service)'),
  ('fact_ambiente', 'homologacion', 'Facturación: homologacion (pruebas de ARCA, no valen) o produccion'),
  ('fact_alicuota_iva', '21', 'Facturación: alícuota de IVA de los servicios (%)'),
  ('fact_dias_vencimiento', '30', 'Facturación: días para el vencimiento de pago de la factura')
on conflict (clave) do nothing;

-- Proveedores: datos para pagar
alter table mant_proveedores add column if not exists condicion_iva text;
alter table mant_proveedores add column if not exists cbu text;
alter table mant_proveedores add column if not exists alias_cbu text;
alter table mant_proveedores add column if not exists plazo_pago_dias int check (plazo_pago_dias >= 0);
-- Clientes: condición frente al IVA (define si la factura es A o B). El Access traía cod_iva como texto.
alter table generadores add column if not exists condicion_iva text check (condicion_iva in ('RI', 'MT', 'EX', 'CF'));
update generadores set condicion_iva = case
    when cod_iva ilike '%mono%' then 'MT' when cod_iva ilike '%exen%' then 'EX'
    when cod_iva ilike '%final%' or upper(trim(cod_iva)) = 'CF' then 'CF' else 'RI' end
  where condicion_iva is null;

-- ---------------------------------------------------------------------
-- Compras
-- ---------------------------------------------------------------------
create table if not exists adm_solicitudes (
  id              bigint generated always as identity primary key,
  fecha           date not null default current_date,
  solicitante     uuid default auth.uid() references perfiles(id) on delete set null,
  area            text not null default 'taller' check (area in ('taller', 'planta', 'administracion', 'otro')),
  motivo          text not null,
  urgencia        text not null default 'normal' check (urgencia in ('normal', 'urgente')),
  vehiculo_id     bigint references mant_vehiculos(id),
  estado          text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada', 'comprada', 'anulada')),
  aprobado_por    uuid references perfiles(id) on delete set null,
  aprobado_fecha  timestamptz,
  motivo_rechazo  text,
  creado          timestamptz not null default now()
);
create table if not exists adm_solicitud_items (
  id            bigint generated always as identity primary key,
  solicitud_id  bigint not null references adm_solicitudes(id) on delete cascade,
  descripcion   text not null,
  cantidad      numeric(12,2) not null check (cantidad > 0),
  unidad        text not null default 'u',
  repuesto_id   bigint references mant_repuestos(id)
);
create table if not exists adm_ordenes_compra (
  id              bigint generated always as identity primary key,
  fecha           date not null default current_date,
  proveedor_id    bigint not null references mant_proveedores(id),
  solicitud_id    bigint references adm_solicitudes(id),
  estado          text not null default 'emitida' check (estado in ('emitida', 'recibida_parcial', 'recibida', 'anulada')),
  condicion_pago  text,
  entrega         text,
  notas           text,
  creado_por      uuid default auth.uid() references perfiles(id) on delete set null,
  creado          timestamptz not null default now()
);
create table if not exists adm_oc_items (
  id               bigint generated always as identity primary key,
  oc_id            bigint not null references adm_ordenes_compra(id) on delete cascade,
  descripcion      text not null,
  cantidad         numeric(12,2) not null check (cantidad > 0),
  unidad           text not null default 'u',
  precio_unitario  numeric(14,2) not null default 0 check (precio_unitario >= 0),  -- sin IVA
  alicuota_iva     numeric(5,2) not null default 21 check (alicuota_iva >= 0),
  repuesto_id      bigint references mant_repuestos(id),
  recibido         numeric(12,2) not null default 0
);
create table if not exists adm_recepciones (
  id           bigint generated always as identity primary key,
  oc_id        bigint not null references adm_ordenes_compra(id),
  fecha        date not null default current_date,
  remito       text,
  recibido_por uuid default auth.uid() references perfiles(id) on delete set null,
  notas        text,
  creado       timestamptz not null default now()
);
create table if not exists adm_recepcion_items (
  id            bigint generated always as identity primary key,
  recepcion_id  bigint not null references adm_recepciones(id) on delete cascade,
  oc_item_id    bigint not null references adm_oc_items(id),
  cantidad      numeric(12,2) not null check (cantidad > 0),
  compra_id     bigint references mant_compras(id) on delete set null   -- la entrada al stock de repuestos, si corresponde
);
create table if not exists adm_facturas_proveedor (
  id               bigint generated always as identity primary key,
  proveedor_id     bigint not null references mant_proveedores(id),
  tipo             text not null default 'A' check (tipo in ('A', 'B', 'C', 'M', 'ticket', 'otro')),
  punto_venta      int,
  numero           bigint,
  fecha            date not null default current_date,
  vencimiento      date,
  neto             numeric(14,2) not null default 0,
  iva              numeric(14,2) not null default 0,
  otros_impuestos  numeric(14,2) not null default 0,   -- percepciones, impuestos internos
  total            numeric(14,2) not null check (total >= 0),
  oc_id            bigint references adm_ordenes_compra(id),
  notas            text,
  creado           timestamptz not null default now()
);
create unique index if not exists adm_facturas_proveedor_unica on adm_facturas_proveedor (proveedor_id, tipo, punto_venta, numero) where numero is not null;
create table if not exists adm_pagos (
  id            bigint generated always as identity primary key,
  proveedor_id  bigint not null references mant_proveedores(id),
  fecha         date not null default current_date,
  medio         text not null default 'transferencia' check (medio in ('transferencia', 'cheque', 'echeq', 'efectivo', 'otro')),
  referencia    text,                           -- nº de transferencia o de cheque
  importe       numeric(14,2) not null check (importe > 0),
  notas         text,
  creado_por    uuid default auth.uid() references perfiles(id) on delete set null,
  creado        timestamptz not null default now()
);
create table if not exists adm_pago_facturas (    -- qué facturas cancela cada pago
  pago_id     bigint not null references adm_pagos(id) on delete cascade,
  factura_id  bigint not null references adm_facturas_proveedor(id),
  importe     numeric(14,2) not null check (importe > 0),
  primary key (pago_id, factura_id)
);

-- ---------------------------------------------------------------------
-- Facturación de los retiros
-- ---------------------------------------------------------------------
create table if not exists adm_precios (
  id             bigint generated always as identity primary key,
  generador_id   bigint references generadores(id) on delete cascade,   -- vacío = lista general
  concepto       text not null check (concepto in ('residuo', 'retiro', 'contenedor', 'abono')),
  corriente_id   bigint references corrientes(id),                      -- para 'residuo' (vacío = cualquier corriente)
  um             unidad_medida,                                         -- para 'residuo': KGS, LTS o MS3
  contenedor     text,                                                  -- para 'contenedor': tambor, bolsón, batea…
  importe        numeric(14,2) not null check (importe >= 0),           -- sin IVA
  vigente_desde  date not null default current_date,
  activo         boolean not null default true,
  notas          text,
  creado         timestamptz not null default now(),
  check (concepto <> 'residuo' or um is not null),
  check (concepto <> 'contenedor' or contenedor is not null)
);
create index if not exists adm_precios_busqueda on adm_precios (concepto, generador_id, corriente_id) where activo;

create table if not exists adm_liquidaciones (
  id            bigint generated always as identity primary key,
  generador_id  bigint not null references generadores(id),
  desde         date not null,
  hasta         date not null,
  estado        text not null default 'borrador' check (estado in ('borrador', 'emitiendo', 'facturada', 'anulada')),
  neto          numeric(14,2) not null default 0,
  alicuota_iva  numeric(5,2) not null default 21,
  iva           numeric(14,2) not null default 0,
  total         numeric(14,2) not null default 0,
  notas         text,
  creado_por    uuid default auth.uid() references perfiles(id) on delete set null,
  creado        timestamptz not null default now(),
  check (hasta >= desde)
);
create table if not exists adm_liquidacion_items (
  id               bigint generated always as identity primary key,
  liquidacion_id   bigint not null references adm_liquidaciones(id) on delete cascade,
  orden            int not null default 0,
  concepto         text not null check (concepto in ('residuo', 'retiro', 'contenedor', 'abono', 'otro')),
  descripcion      text not null,
  cantidad         numeric(14,3) not null,
  unidad           text,
  precio_unitario  numeric(14,2),
  importe          numeric(14,2) not null default 0
);
create table if not exists adm_liquidacion_manifiestos (   -- un manifiesto se liquida una sola vez
  liquidacion_id  bigint not null references adm_liquidaciones(id) on delete cascade,
  manifiesto_id   bigint not null references manifiestos(id) unique,
  primary key (liquidacion_id, manifiesto_id)
);

create table if not exists adm_facturas (                   -- facturas electrónicas emitidas (ARCA)
  id                  bigint generated always as identity primary key,
  liquidacion_id      bigint references adm_liquidaciones(id),
  generador_id        bigint not null references generadores(id),
  tipo_cbte           int not null,                 -- 1 factura A · 6 factura B · 11 factura C · 3/8/13 notas de crédito
  punto_venta         int not null,
  numero              bigint,
  fecha               date not null,
  serv_desde          date,
  serv_hasta          date,
  vencimiento_pago    date,
  cliente_nombre      text not null,
  cliente_cuit        text,
  cliente_condicion   text,
  cliente_domicilio   text,
  doc_tipo            int not null default 80,      -- 80 CUIT · 96 DNI · 99 consumidor final sin identificar
  factura_asociada_id bigint references adm_facturas(id),   -- en una nota de crédito: la factura que anula
  neto                numeric(14,2) not null,
  alicuota_iva        numeric(5,2) not null,
  iva                 numeric(14,2) not null,
  total               numeric(14,2) not null,
  cae                 text,
  cae_vto             date,
  ambiente            text not null,                -- homologacion (no vale) o produccion
  estado              text not null default 'autorizada' check (estado in ('autorizada', 'rechazada')),
  observaciones       text,
  respuesta           jsonb,
  creado_por          uuid references perfiles(id) on delete set null,
  creado              timestamptz not null default now()
);
create unique index if not exists adm_facturas_numero on adm_facturas (ambiente, punto_venta, tipo_cbte, numero) where numero is not null and estado = 'autorizada';
create table if not exists adm_afip_tokens (               -- ticket de acceso de ARCA (lo usa solo la función)
  servicio  text not null,
  ambiente  text not null,
  token     text not null,
  sign      text not null,
  vence     timestamptz not null,
  primary key (servicio, ambiente)
);

create index if not exists adm_oc_items_oc on adm_oc_items (oc_id);
create index if not exists adm_facturas_prov_proveedor on adm_facturas_proveedor (proveedor_id, fecha desc);
create index if not exists adm_pagos_proveedor on adm_pagos (proveedor_id, fecha desc);
create index if not exists adm_liquidaciones_generador on adm_liquidaciones (generador_id, desde desc);

-- ---------------------------------------------------------------------
-- Reglas de compras
-- ---------------------------------------------------------------------
/** Solo quien aprueba puede pasar una solicitud a aprobada o rechazada */
create or replace function adm_solicitud_antes() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.estado is distinct from old.estado and new.estado in ('aprobada', 'rechazada') then
    if auth.uid() is not null and not adm_aprueba() then
      raise exception 'Solo el dueño, la gerencia o un administrador pueden aprobar o rechazar solicitudes de compra.';
    end if;
    new.aprobado_por := auth.uid(); new.aprobado_fecha := now();
    if new.estado = 'rechazada' and coalesce(trim(new.motivo_rechazo), '') = '' then raise exception 'Escribí por qué se rechaza.'; end if;
  end if;
  if tg_op = 'INSERT' and new.estado <> 'pendiente' and auth.uid() is not null and not adm_aprueba() then
    new.estado := 'pendiente';
  end if;
  return new;
end $$;
drop trigger if exists adm_solicitudes_antes on adm_solicitudes;
create trigger adm_solicitudes_antes before insert or update on adm_solicitudes for each row execute function adm_solicitud_antes();

/** La orden de compra sale de una solicitud aprobada, y la deja como comprada */
create or replace function adm_oc_solicitud() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.solicitud_id is not null then
    if (select estado from adm_solicitudes where id = new.solicitud_id) not in ('aprobada', 'comprada') then
      raise exception 'La solicitud Nº % todavía no está aprobada.', new.solicitud_id;
    end if;
    update adm_solicitudes set estado = 'comprada' where id = new.solicitud_id and estado = 'aprobada';
  end if;
  return new;
end $$;
drop trigger if exists adm_ordenes_compra_solicitud on adm_ordenes_compra;
create trigger adm_ordenes_compra_solicitud before insert on adm_ordenes_compra for each row execute function adm_oc_solicitud();

/** Recepción: suma lo recibido a la orden, actualiza su estado y, si es un repuesto, lo entra al stock */
create or replace function adm_recepcion_item() returns trigger language plpgsql security definer set search_path = public as $$
declare it adm_oc_items; oc adm_ordenes_compra; r adm_recepciones; v_compra bigint;
begin
  if tg_op = 'DELETE' then
    update adm_oc_items set recibido = recibido - old.cantidad where id = old.oc_item_id;
    if old.compra_id is not null then delete from mant_compras where id = old.compra_id; end if;
    select * into it from adm_oc_items where id = old.oc_item_id;
  else
    select * into it from adm_oc_items where id = new.oc_item_id;
    select * into r from adm_recepciones where id = new.recepcion_id;
    if it.oc_id <> r.oc_id then raise exception 'Ese renglón es de otra orden de compra.'; end if;
    if it.recibido + new.cantidad > it.cantidad * 1.2 then
      raise exception 'Se reciben % de "%" y la orden pide %.', new.cantidad, it.descripcion, it.cantidad;
    end if;
    update adm_oc_items set recibido = recibido + new.cantidad where id = new.oc_item_id;
    select * into oc from adm_ordenes_compra where id = it.oc_id;
    if it.repuesto_id is not null then
      insert into mant_compras (fecha, repuesto_id, cantidad, costo_unitario, proveedor_id, factura, notas)
        values (r.fecha, it.repuesto_id, new.cantidad, it.precio_unitario, oc.proveedor_id, r.remito, 'Orden de compra Nº ' || oc.id)
        returning id into v_compra;
      update adm_recepcion_items set compra_id = v_compra where id = new.id;
    end if;
  end if;
  update adm_ordenes_compra o set estado = case
      when not exists (select 1 from adm_oc_items where oc_id = o.id and recibido > 0) then 'emitida'
      when exists (select 1 from adm_oc_items where oc_id = o.id and recibido < cantidad) then 'recibida_parcial'
      else 'recibida' end
    where o.id = it.oc_id and o.estado <> 'anulada';
  return null;
end $$;
drop trigger if exists adm_recepcion_items_efecto on adm_recepcion_items;
create trigger adm_recepcion_items_efecto after insert or delete on adm_recepcion_items for each row execute function adm_recepcion_item();

/** Un pago no puede cancelar más que el saldo de la factura, ni facturas de otro proveedor */
create or replace function adm_pago_factura_valida() returns trigger language plpgsql as $$
declare f adm_facturas_proveedor; v_pagado numeric;
begin
  select * into f from adm_facturas_proveedor where id = new.factura_id;
  if f.proveedor_id <> (select proveedor_id from adm_pagos where id = new.pago_id) then raise exception 'Esa factura es de otro proveedor.'; end if;
  select coalesce(sum(importe), 0) into v_pagado from adm_pago_facturas where factura_id = new.factura_id and pago_id <> new.pago_id;
  if v_pagado + new.importe > f.total + 0.01 then
    raise exception 'La factura % tiene un saldo de $ % y se quieren cancelar $ %.', coalesce(f.punto_venta || '-' || f.numero, '#' || f.id), f.total - v_pagado, new.importe;
  end if;
  return new;
end $$;
drop trigger if exists adm_pago_facturas_valida on adm_pago_facturas;
create trigger adm_pago_facturas_valida before insert or update on adm_pago_facturas for each row execute function adm_pago_factura_valida();

-- ---------------------------------------------------------------------
-- Facturación: precios y liquidación
-- ---------------------------------------------------------------------
/** El precio que corresponde: primero el especial del cliente, después la lista general; el vigente a esa fecha */
drop function if exists adm_precio(bigint, text, bigint, unidad_medida, text, date);
create or replace function adm_precio(p_generador bigint, p_concepto text, p_corriente bigint, p_um unidad_medida, p_contenedor text, p_fecha date, p_solo_cliente boolean default false)
returns numeric language sql stable set search_path = public as $$
  select importe from adm_precios
  where activo and concepto = p_concepto and vigente_desde <= p_fecha
    and (generador_id = p_generador or (generador_id is null and not p_solo_cliente))
    and (p_concepto <> 'residuo' or ((corriente_id = p_corriente or corriente_id is null) and um = p_um))
    and (p_concepto <> 'contenedor' or lower(trim(contenedor)) = lower(trim(p_contenedor)))
  order by (generador_id is not null) desc, (corriente_id is not null) desc, vigente_desde desc
  limit 1
$$;

/** Lo que se le factura a un cliente en un período: los manifiestos sin liquidar y los renglones con sus precios.
 *  No guarda nada: es la vista previa. */
create or replace function adm_liquidacion_previa(p_generador bigint, p_desde date, p_hasta date)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare v_man jsonb; v_items jsonb; v_alic numeric := coalesce(nullif((select valor from parametros where clave = 'fact_alicuota_iva'), '')::numeric, 21);
  v_abono boolean := adm_precio(p_generador, 'abono', null, null, null, p_hasta, true) is not null;  -- con abono, la lista general no se usa
begin
  if not adm_lee() then raise exception 'Tu usuario no entra al módulo de administración.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'numero', m.numero, 'fecha', m.fecha) order by m.fecha, m.numero), '[]') into v_man
  from manifiestos m
  where m.generador_id = p_generador and m.fecha between p_desde and p_hasta and not m.anulado and m.viaje_id is null
    and not exists (select 1 from adm_liquidacion_manifiestos lm join adm_liquidaciones l on l.id = lm.liquidacion_id
                    where lm.manifiesto_id = m.id and l.estado <> 'anulada');

  with man as (select (x->>'id')::bigint as id from jsonb_array_elements(v_man) x),
  res as (      -- residuos por corriente y unidad
    select 'residuo' as concepto, 1 as grupo, c.codigo || ' · ' || coalesce(upper(left(c.descripcion, 1)) || lower(substr(left(c.descripcion, 60), 2)), '') as descripcion,
      sum(i.cantidad) as cantidad, i.um::text as unidad,
      -- con abono: solo valen los precios especiales del cliente y lo demás va incluido en el abono ($ 0);
      -- sin abono: el precio del cliente o el de la lista general (si no hay, queda marcado sin precio)
      case when v_abono
           then coalesce(adm_precio(p_generador, 'residuo', i.corriente_id, i.um, null, p_hasta, true), 0)
           else adm_precio(p_generador, 'residuo', i.corriente_id, i.um, null, p_hasta) end as precio
    from man m join manifiesto_items i on i.manifiesto_id = m.id join corrientes c on c.id = i.corriente_id
    group by c.codigo, c.descripcion, i.corriente_id, i.um
  ), ret as (        -- retiros (un manifiesto = un retiro), solo si hay precio por retiro
    select 'retiro', 2, 'Retiros (manifiestos)', count(*)::numeric, 'retiros', adm_precio(p_generador, 'retiro', null, null, null, p_hasta, v_abono)
    from man having count(*) > 0 and adm_precio(p_generador, 'retiro', null, null, null, p_hasta, v_abono) is not null
  ), con as (        -- contenedores con precio, por tipo
    select 'contenedor', 3, 'Contenedor: ' || lower(trim(i.contenedor)), count(*)::numeric, 'u',
      adm_precio(p_generador, 'contenedor', null, null, lower(trim(i.contenedor)), p_hasta, v_abono)
    from man m join manifiesto_items i on i.manifiesto_id = m.id
    where coalesce(trim(i.contenedor), '') <> ''
    group by lower(trim(i.contenedor))
    having adm_precio(p_generador, 'contenedor', null, null, lower(trim(i.contenedor)), p_hasta, v_abono) is not null
  ), abo as (        -- abono mensual: uno por cada mes del período (solo si el cliente tiene abono)
    select 'abono', 0, 'Abono mensual', count(distinct date_trunc('month', d))::numeric, 'meses', adm_precio(p_generador, 'abono', null, null, null, p_hasta, true)
    from generate_series(p_desde, p_hasta, interval '1 day') d
    having adm_precio(p_generador, 'abono', null, null, null, p_hasta, true) is not null
  ), todo as (select * from res union all select * from ret union all select * from con union all select * from abo)
  select coalesce(jsonb_agg(jsonb_build_object('concepto', concepto, 'descripcion', descripcion, 'cantidad', round(cantidad, 3), 'unidad', unidad,
           'precio_unitario', precio, 'importe', round(coalesce(precio, 0) * cantidad, 2)) order by grupo, descripcion), '[]')
    into v_items from todo;

  return jsonb_build_object('manifiestos', v_man, 'items', v_items, 'alicuota_iva', v_alic,
    'sin_precio', (select count(*) from jsonb_array_elements(v_items) x where x->'precio_unitario' = 'null'::jsonb));
end $$;

/** Guarda la liquidación (borrador) con sus renglones y marca los manifiestos como liquidados */
create or replace function adm_guardar_liquidacion(p_generador bigint, p_desde date, p_hasta date, p_notas text default null)
returns bigint language plpgsql security invoker set search_path = public as $$
declare v jsonb; v_id bigint; v_neto numeric; v_alic numeric;
begin
  if not adm_edita() then raise exception 'Tu usuario no puede cargar en administración.'; end if;
  v := adm_liquidacion_previa(p_generador, p_desde, p_hasta);
  if jsonb_array_length(v->'items') = 0 then raise exception 'No hay nada para liquidar en ese período (sin manifiestos sin liquidar ni abono).'; end if;
  if (v->>'sin_precio')::int > 0 then raise exception 'Hay % renglones sin precio. Cargá los precios que faltan (lista general o del cliente) y volvé a armarla.', v->>'sin_precio'; end if;
  v_alic := (v->>'alicuota_iva')::numeric;
  select coalesce(sum((x->>'importe')::numeric), 0) into v_neto from jsonb_array_elements(v->'items') x;
  insert into adm_liquidaciones (generador_id, desde, hasta, neto, alicuota_iva, iva, total, notas)
    values (p_generador, p_desde, p_hasta, v_neto, v_alic, round(v_neto * v_alic / 100, 2), v_neto + round(v_neto * v_alic / 100, 2), p_notas)
    returning id into v_id;
  insert into adm_liquidacion_items (liquidacion_id, orden, concepto, descripcion, cantidad, unidad, precio_unitario, importe)
    select v_id, n, x->>'concepto', x->>'descripcion', (x->>'cantidad')::numeric, x->>'unidad', (x->>'precio_unitario')::numeric, (x->>'importe')::numeric
    from jsonb_array_elements(v->'items') with ordinality as t(x, n);
  insert into adm_liquidacion_manifiestos (liquidacion_id, manifiesto_id)
    select v_id, (x->>'id')::bigint from jsonb_array_elements(v->'manifiestos') x;
  return v_id;
end $$;

/** Recalcula el total de una liquidación en borrador (si se edita un renglón a mano) */
create or replace function adm_liquidacion_totales() returns trigger language plpgsql security definer set search_path = public as $$
declare v_id bigint := coalesce(new.liquidacion_id, old.liquidacion_id);
begin
  update adm_liquidaciones l set neto = t.neto, iva = round(t.neto * l.alicuota_iva / 100, 2), total = t.neto + round(t.neto * l.alicuota_iva / 100, 2)
    from (select coalesce(sum(importe), 0) as neto from adm_liquidacion_items where liquidacion_id = v_id) t
    where l.id = v_id;
  return null;
end $$;
drop trigger if exists adm_liquidacion_items_totales on adm_liquidacion_items;
create trigger adm_liquidacion_items_totales after insert or update or delete on adm_liquidacion_items for each row execute function adm_liquidacion_totales();

/** Una liquidación facturada no se toca; al anularla, sus manifiestos quedan libres para otra */
create or replace function adm_liquidacion_antes() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.estado in ('facturada', 'emitiendo') then raise exception 'Esa liquidación ya está facturada: para corregirla hace falta una nota de crédito.'; end if;
    return old;
  end if;
  if old.estado = 'facturada' and (new.estado <> 'facturada' or new.neto <> old.neto or new.generador_id <> old.generador_id) and auth.uid() is not null then
    raise exception 'Esa liquidación ya está facturada: para corregirla hace falta una nota de crédito.';
  end if;
  if new.estado = 'anulada' and old.estado <> 'anulada' then delete from adm_liquidacion_manifiestos where liquidacion_id = new.id; end if;
  return new;
end $$;
drop trigger if exists adm_liquidaciones_antes on adm_liquidaciones;
create trigger adm_liquidaciones_antes before update or delete on adm_liquidaciones for each row execute function adm_liquidacion_antes();

create or replace function adm_liquidacion_items_editables() returns trigger language plpgsql as $$
begin
  if (select estado from adm_liquidaciones where id = coalesce(new.liquidacion_id, old.liquidacion_id)) <> 'borrador' and auth.uid() is not null then
    raise exception 'Solo se pueden cambiar los renglones de una liquidación en borrador.';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists adm_liquidacion_items_editables on adm_liquidacion_items;
create trigger adm_liquidacion_items_editables before insert or update or delete on adm_liquidacion_items for each row execute function adm_liquidacion_items_editables();

-- Las facturas emitidas solo las escribe la función "facturar" (con la clave de servicio)
create or replace function adm_facturas_solo_funcion() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then raise exception 'Las facturas electrónicas las registra solo el sistema al emitirlas en ARCA.'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists adm_facturas_solo_funcion on adm_facturas;
create trigger adm_facturas_solo_funcion before insert or update or delete on adm_facturas for each row execute function adm_facturas_solo_funcion();

-- Historial (Logs del sistema)
do $$ declare t text;
begin
  foreach t in array array['adm_solicitudes', 'adm_solicitud_items', 'adm_ordenes_compra', 'adm_oc_items', 'adm_recepciones', 'adm_recepcion_items',
                           'adm_facturas_proveedor', 'adm_pagos', 'adm_pago_facturas', 'adm_precios', 'adm_liquidaciones', 'adm_liquidacion_items', 'adm_facturas'] loop
    execute format('drop trigger if exists %I on %I', t || '_historial', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function registrar_historial()', t || '_historial', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Vistas
-- ---------------------------------------------------------------------
create or replace view adm_facturas_proveedor_saldo with (security_invoker = true) as
  select f.*, p.nombre as proveedor, coalesce(pf.pagado, 0) as pagado, f.total - coalesce(pf.pagado, 0) as saldo,
    case when f.total - coalesce(pf.pagado, 0) <= 0.01 then 'pagada'
         when f.vencimiento is not null and f.vencimiento < current_date then 'vencida'
         when coalesce(pf.pagado, 0) > 0 then 'parcial' else 'pendiente' end as estado
  from adm_facturas_proveedor f
  join mant_proveedores p on p.id = f.proveedor_id
  left join (select factura_id, sum(importe) as pagado from adm_pago_facturas group by factura_id) pf on pf.factura_id = f.id;

create or replace view adm_cuenta_proveedores with (security_invoker = true) as
  select p.id as proveedor_id, p.nombre, p.cuit, p.rubro, p.cbu, p.alias_cbu,
    coalesce(sum(f.total), 0) as facturado,
    coalesce(sum(f.pagado), 0) as pagado_imputado,
    (select coalesce(sum(importe), 0) from adm_pagos where proveedor_id = p.id) as pagado,
    coalesce(sum(f.saldo), 0) as saldo,
    coalesce(sum(f.saldo) filter (where f.estado = 'vencida'), 0) as vencido,
    min(f.vencimiento) filter (where f.saldo > 0.01) as proximo_vencimiento
  from mant_proveedores p left join adm_facturas_proveedor_saldo f on f.proveedor_id = p.id
  group by p.id;

create or replace view adm_ordenes_compra_vista with (security_invoker = true) as
  select o.*, p.nombre as proveedor,
    round(coalesce(sum(i.cantidad * i.precio_unitario), 0), 2) as neto,
    round(coalesce(sum(i.cantidad * i.precio_unitario * (1 + i.alicuota_iva / 100)), 0), 2) as total,
    count(i.id) as renglones
  from adm_ordenes_compra o join mant_proveedores p on p.id = o.proveedor_id left join adm_oc_items i on i.oc_id = o.id
  group by o.id, p.nombre;

create or replace view adm_liquidaciones_vista with (security_invoker = true) as
  select l.*, g.nombre as cliente, g.cuit as cliente_cuit, g.condicion_iva as cliente_condicion,
    (select count(*) from adm_liquidacion_manifiestos where liquidacion_id = l.id) as manifiestos,
    f.id as factura_id, f.tipo_cbte, f.punto_venta, f.numero as factura_numero, f.cae, f.ambiente
  from adm_liquidaciones l join generadores g on g.id = l.generador_id
  left join lateral (select * from adm_facturas where liquidacion_id = l.id and estado = 'autorizada' order by id desc limit 1) f on true;

/** Retiros del período sin liquidar, por cliente (para no dejar nada sin facturar) */
create or replace function adm_sin_liquidar(p_desde date, p_hasta date)
returns table (generador_id bigint, cliente text, manifiestos bigint, primero date, ultimo date)
language sql stable security invoker set search_path = public as $$
  select m.generador_id, g.nombre, count(*), min(m.fecha), max(m.fecha)
  from manifiestos m join generadores g on g.id = m.generador_id
  where adm_lee() and m.fecha between p_desde and p_hasta and not m.anulado and m.viaje_id is null
    and not exists (select 1 from adm_liquidacion_manifiestos lm join adm_liquidaciones l on l.id = lm.liquidacion_id
                    where lm.manifiesto_id = m.id and l.estado <> 'anulada')
  group by m.generador_id, g.nombre order by count(*) desc
$$;

-- ---------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------
do $$ declare t text;
begin
  foreach t in array array['adm_solicitudes', 'adm_solicitud_items', 'adm_ordenes_compra', 'adm_oc_items', 'adm_recepciones', 'adm_recepcion_items',
                           'adm_facturas_proveedor', 'adm_pagos', 'adm_pago_facturas', 'adm_precios', 'adm_liquidaciones', 'adm_liquidacion_items',
                           'adm_liquidacion_manifiestos', 'adm_facturas'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_ver', t);
    execute format('drop policy if exists %I on %I', t || '_cargar', t);
    execute format('create policy %I on %I for select using ((select adm_lee()))', t || '_ver', t);
    if t <> 'adm_facturas' then
      execute format('create policy %I on %I for all using ((select adm_edita())) with check ((select adm_edita()))', t || '_cargar', t);
      execute format('grant select, insert, update, delete on %I to authenticated', t);
    else
      execute format('grant select on %I to authenticated', t);
    end if;
  end loop;
end $$;
alter table adm_afip_tokens enable row level security;   -- sin políticas: solo la clave de servicio
revoke all on adm_afip_tokens from anon, authenticated;
-- Quien entra a administración también ve y carga proveedores (la tabla de mantenimiento)
drop policy if exists mant_proveedores_ver_adm on mant_proveedores;
create policy mant_proveedores_ver_adm on mant_proveedores for select using ((select adm_lee()));
drop policy if exists mant_proveedores_cargar_adm on mant_proveedores;
create policy mant_proveedores_cargar_adm on mant_proveedores for all using ((select adm_edita())) with check ((select adm_edita()));
-- y los repuestos y vehículos para elegirlos en una solicitud o una orden de compra
drop policy if exists mant_repuestos_ver_adm on mant_repuestos;
create policy mant_repuestos_ver_adm on mant_repuestos for select using ((select adm_lee()));
drop policy if exists mant_vehiculos_ver_adm on mant_vehiculos;
create policy mant_vehiculos_ver_adm on mant_vehiculos for select using ((select adm_lee()));
grant select on adm_facturas_proveedor_saldo, adm_cuenta_proveedores, adm_ordenes_compra_vista, adm_liquidaciones_vista to authenticated;
revoke all on adm_facturas_proveedor_saldo, adm_cuenta_proveedores, adm_ordenes_compra_vista, adm_liquidaciones_vista from anon;
revoke execute on function adm_liquidacion_previa(bigint, date, date), adm_guardar_liquidacion(bigint, date, date, text), adm_sin_liquidar(date, date) from anon;
