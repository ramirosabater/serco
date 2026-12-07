-- =====================================================================
-- Gestión Serco · Certificado al cliente sobre la hoja preimpresa (20/11/2026)
--
-- El certificado de almacenamiento ("CERTIFICADO DE ALMACENAMIENTO DE RESIDUOS PELIGROSOS Nº 734 - …") viene
-- preimpreso y numerado. Al emitir, se usa el número de la hoja que se va a imprimir: el sistema propone el
-- siguiente y la persona lo confirma o lo cambia. Además, el certificado trae lo que pide el formulario:
-- el Manifiesto Nación con su fecha y cada manifiesto de transporte con su fecha.
-- Se puede correr más de una vez.
-- =====================================================================

-- Emitir con el número de la hoja (si no se indica, el siguiente correlativo, como antes)
drop function if exists emitir_certificado_serco(bigint, bigint);
create or replace function emitir_certificado_serco(p_certificado bigint, p_generador bigint, p_numero integer default null) returns integer
language plpgsql security definer set search_path = public as $$
declare v_num integer; v_rpg integer; v_ult integer;
begin
  if not puede_editar() then raise exception 'Tu usuario no puede emitir certificados'; end if;
  if not exists (select 1 from manifiesto_items i join manifiestos m on m.id = i.manifiesto_id
                 where i.certificado_id = p_certificado and m.generador_id = p_generador and not m.anulado and m.viaje_id is null) then
    raise exception 'Ese generador no tiene residuos en ese certificado';
  end if;

  -- si ya tenía número, se usa ese (y se le suman los residuos que hubieran quedado sin número)
  select max(i.cert_rp_nro) into v_num from manifiesto_items i join manifiestos m on m.id = i.manifiesto_id
  where i.certificado_id = p_certificado and m.generador_id = p_generador;

  select nullif(regexp_replace(valor, '\D', '', 'g'), '')::integer into v_rpg from parametros where clave = 'rpgyosp_serco';
  if v_rpg is null then raise exception 'Falta cargar el RPGyOSP de Serco en Configuración → Parámetros (rpgyosp_serco)'; end if;

  if v_num is null then
    insert into parametros (clave, valor, descripcion)
    values ('proximo_cert_rp', '0', 'Último número de certificado RPGyOSP emitido por Serco (el próximo es este + 1)')
    on conflict (clave) do nothing;
    select coalesce(nullif(regexp_replace(valor, '\D', '', 'g'), '')::integer, 0) into v_ult
    from parametros where clave = 'proximo_cert_rp' for update;
    if p_numero is not null then
      -- el número de la hoja preimpresa
      if p_numero <= 0 then raise exception 'El número del certificado tiene que ser mayor a cero'; end if;
      if exists (select 1 from manifiesto_items where cert_rp_nro = p_numero) then
        raise exception 'El certificado Nº % ya se usó: revisá el número de la hoja', p_numero;
      end if;
      v_num := p_numero;
    else
      v_num := greatest(v_ult, coalesce((select max(cert_rp_nro) from manifiesto_items), 0)) + 1;
    end if;
    update parametros set valor = greatest(v_ult, v_num)::text where clave = 'proximo_cert_rp';
  elsif p_numero is not null and p_numero <> v_num then
    raise exception 'Este certificado ya se emitió con el Nº %', v_num;
  end if;

  update manifiesto_items i set cert_rp_nro = v_num, rpg_nro = v_rpg
  from manifiestos m
  where m.id = i.manifiesto_id and i.certificado_id = p_certificado and m.generador_id = p_generador
    and not m.anulado and m.viaje_id is null and i.cert_rp_nro is null;

  update certificados set fecha_listado = coalesce(fecha_listado, current_date) where id = p_certificado;
  return v_num;
end $$;
revoke all on function emitir_certificado_serco(bigint, bigint, integer) from public, anon;
grant execute on function emitir_certificado_serco(bigint, bigint, integer) to authenticated;

-- Todo lo que hace falta para imprimir: un renglón por corriente, con cada manifiesto y su fecha,
-- y por cada certificado del operador su Manifiesto Nación con la fecha
create or replace function certificado_serco(p_numero integer) returns jsonb
language sql stable security invoker set search_path = public as $$
  with it as (
    select i.*, m.numero as man_numero, m.fecha as man_fecha, m.generador_id, m.transportista_id
    from manifiesto_items i join manifiestos m on m.id = i.manifiesto_id
    where i.cert_rp_nro = p_numero
  ), cab as (
    select (select min(generador_id) from it) as generador_id, (select min(certificado_id) from it) as certificado_id
  ), por_corriente as (
    select x.certificado_id, c.codigo as corriente, c.estado_fisico, x.um, sum(x.cantidad) as cantidad,
           (select jsonb_agg(jsonb_build_object('numero', y.numero, 'fecha', y.fecha) order by y.fecha, y.numero)
              from (select distinct z.man_numero as numero, z.man_fecha as fecha from it z
                    where z.certificado_id is not distinct from x.certificado_id and z.corriente_id is not distinct from x.corriente_id and z.um = x.um) y) as manifiestos,
           min(x.man_fecha) as fecha_desde, max(x.man_fecha) as fecha,
           string_agg(distinct t.nombre, ' / ') as transportista, string_agg(distinct t.hab_pro_nro, ' / ') as transportista_rpg
    from it x left join corrientes c on c.id = x.corriente_id left join transportistas t on t.id = x.transportista_id
    group by x.certificado_id, x.corriente_id, c.codigo, c.estado_fisico, x.um
  )
  select case when not exists (select 1 from it) then null else jsonb_build_object(
    'numero', p_numero,
    'rpg', (select max(rpg_nro) from it),
    'generador', (select jsonb_build_object('nombre', g.nombre, 'cuit', g.cuit, 'direccion', g.direccion, 'ciudad', g.ciudad,
                   'provincia', g.provincia, 'hab_mun_nro', g.hab_mun_nro, 'email', g.email)
                  from generadores g, cab where g.id = cab.generador_id),
    'certificados', (select coalesce(jsonb_agg(jsonb_build_object(
          'numero', ce.numero, 'fecha', ce.fecha, 'fecha_listado', ce.fecha_listado, 'tipo_tratamiento', ce.tipo_tratamiento,
          'operador', jsonb_build_object('nombre', o.nombre, 'ubicacion', coalesce(o.ubicacion, o.localidad)),
          'nacion', (select jsonb_build_object('numero', mn.numero, 'fecha', mn.fecha) from manifiestos_nacion mn where mn.id = ce.manifiesto_nacion_id),
          'planta', (select jsonb_build_object('nombre', gp.nombre, 'cuit', gp.cuit, 'direccion', gp.direccion, 'ciudad', gp.ciudad,
                       'provincia', gp.provincia, 'telefono', gp.telefono, 'email', gp.email, 'hab_pro_nro', gp.hab_pro_nro,
                       'hab_pro_vto', gp.hab_pro_vto, 'hab_nac_nro', gp.hab_nac_nro, 'hab_nac_vto', gp.hab_nac_vto,
                       'hab_mun_nro', gp.hab_mun_nro, 'hab_mun_vto', gp.hab_mun_vto)
                     from generadores_principales gp where gp.id = ce.generador_principal_id),
          'residuos', (select jsonb_agg(jsonb_build_object(
                'corriente', r.corriente, 'estado_fisico', r.estado_fisico, 'cantidad', r.cantidad, 'um', r.um,
                'manifiestos', r.manifiestos, 'fecha_desde', r.fecha_desde, 'fecha', r.fecha,
                'transportista', r.transportista, 'transportista_rpg', r.transportista_rpg)
                order by r.corriente, r.um)
              from por_corriente r where r.certificado_id is not distinct from ce.id))
          order by ce.fecha), '[]')
        from certificados ce left join operadores o on o.id = ce.operador_id
        where ce.id in (select certificado_id from it)),
    'serco', (select jsonb_object_agg(clave, valor) from parametros where clave in ('rpgyosp_serco'))
  ) end
$$;
grant execute on function certificado_serco(integer) to authenticated;
