-- Fase 3. Productores, recepción de lotes y evaluaciones de calidad (docs/fase-3-diseno.md).
-- No edita migraciones previas. Solo concede a ct_ops lo que estas cinco operaciones necesitan,
-- por columna y sin DELETE. authenticated sigue sin escribir: solo ejecuta las firmas publicadas.
begin;
grant ct_ops to postgres;
grant create on schema private to ct_ops;

-- Clave de reintento de las dos tablas que aún no la tenían. Nullable: las filas anteriores no la usan.
-- Los lotes se reintentan con la clave de su movimiento `entry` (índice movement_request).
alter table public.producers add column idempotency_key uuid;
alter table public.quality_assessments add column idempotency_key uuid;
create unique index producer_request on public.producers(created_by, idempotency_key)
  where idempotency_key is not null;
create unique index assessment_request on public.quality_assessments(assessed_by, idempotency_key)
  where idempotency_key is not null;

-- La clave de reintento no es un dato de negocio: el cliente lee las demás columnas, como en orders.
revoke select on public.producers, public.quality_assessments from authenticated;
grant select(id, distributor_id, created_by, name, document_number, phone, department, province, district,
  locality, farm_name, latitude, longitude, archived_at, created_at, updated_at) on public.producers to authenticated;
grant select(id, lot_id, assessed_by, assessed_at, moisture_percent, defect_percent, cupping_score,
  classification, observations, created_at) on public.quality_assessments to authenticated;

-- Privilegios internos mínimos. Sin DELETE ni TRUNCATE. coffee_lots no recibe UPDATE: el precio y la
-- publicación pertenecen a fases posteriores. inventory_movements solo admite columnas de una entrada:
-- sin order_id, reservation_id, reason ni is_loss, los CHECK impiden cualquier otro tipo de movimiento.
grant select(id, distributor_id, created_by, name, document_number, phone, department, province, district,
  locality, farm_name, latitude, longitude, archived_at, idempotency_key) on public.producers to ct_ops;
grant insert(distributor_id, created_by, name, document_number, phone, department, province, district,
  locality, farm_name, latitude, longitude, idempotency_key) on public.producers to ct_ops;
grant update(name, document_number, phone, department, province, district, locality, farm_name,
  latitude, longitude, archived_at) on public.producers to ct_ops;
grant select(id, code, variety, harvest_date, received_at, process_type, received_weight_kg, notes)
  on public.coffee_lots to ct_ops;
grant insert(code, producer_id, distributor_id, variety, harvest_date, received_at, process_type,
  received_weight_kg, notes) on public.coffee_lots to ct_ops;
grant select(id, lot_id, assessed_by, assessed_at, moisture_percent, defect_percent, cupping_score,
  classification, observations, idempotency_key) on public.quality_assessments to ct_ops;
grant insert(lot_id, assessed_by, moisture_percent, defect_percent, cupping_score, classification,
  observations, idempotency_key) on public.quality_assessments to ct_ops;
grant select(id, lot_id, movement_type, quantity_kg, performed_by, idempotency_key)
  on public.inventory_movements to ct_ops;
grant insert(lot_id, movement_type, quantity_kg, performed_by, idempotency_key)
  on public.inventory_movements to ct_ops;

-- Normalización y validación comunes. Sin efectos y sin acceso a tablas.
create function private.clean_text(p text, p_max int, p_required boolean default false,
  p_multiline boolean default false) returns text
language plpgsql immutable security invoker set search_path = '' as $$
declare
  v text := nullif(btrim(p, E' \t\r\n'), '');
  forbidden text := case when p_multiline then '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]' else '[\x01-\x1f\x7f]' end;
begin
  if v is null then
    if p_required then raise invalid_parameter_value; end if;
    return null;
  end if;
  if length(v) > p_max or v ~ forbidden then
    raise invalid_parameter_value;
  end if;
  return v;
end $$;

-- Decimal exacto desde texto, antes de cualquier conversión. Solo dígitos ASCII, punto opcional y, si se
-- permite, un signo menos. Cuenta también los ceros finales: un exceso de decimales se rechaza, no se redondea.
create function private.parse_decimal(p text, p_int_digits int, p_scale int, p_required boolean default false,
  p_signed boolean default false) returns numeric
language plpgsql immutable security invoker set search_path = '' as $$
declare v text := p;
begin
  if p is null or p = '' then
    if p_required then raise invalid_parameter_value; end if;
    return null;
  end if;
  if p_signed and left(v, 1) = '-' then v := substr(v, 2); end if;
  if v !~ ('^[0-9]+(\.[0-9]{1,' || p_scale || '})?$')
     or length(regexp_replace(split_part(v, '.', 1), '^0+', '')) > p_int_digits then
    raise invalid_parameter_value;
  end if;
  return p::numeric;
end $$;

-- Código de lote generado en la base: alfabeto sin I, L, O, 0 ni 1. Nadie lo escribe, así un conflicto
-- no puede revelar códigos de otro distribuidor.
create function private.new_lot_code(p_day date) returns text
language plpgsql volatile security invoker set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  raw bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  suffix text := '';
begin
  for i in 0..5 loop
    suffix := suffix || substr(alphabet, (get_byte(raw, i) % 31) + 1, 1);
  end loop;
  return 'LT-' || to_char(p_day, 'YYYYMMDD') || '-' || suffix;
end $$;

-- Actor de la sesión con rol operativo. Solo administrador o distribuidor activos. Aislamiento previsto.
create function private.operator_id() returns uuid
language plpgsql volatile security invoker set search_path = '' as $$
declare
  actor uuid := private.session_actor_id();
  actor_kind text := private.actor_role();
begin
  if current_setting('transaction_isolation') <> 'read committed' or actor is null
     or actor_kind is null or actor_kind not in ('admin', 'distributor') then
    raise insufficient_privilege;
  end if;
  return actor;
end $$;

-- Defensa en profundidad, independiente de las funciones: el responsable y el autor no cambian, y el
-- nombre y la procedencia quedan congelados en cuanto el productor tiene un lote.
create function private.guard_producer() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if (old.distributor_id, old.created_by, old.idempotency_key)
     is distinct from (new.distributor_id, new.created_by, new.idempotency_key) then
    raise insufficient_privilege;
  end if;
  if (old.name, old.department, old.province, old.district, old.locality, old.farm_name, old.latitude, old.longitude)
     is distinct from (new.name, new.department, new.province, new.district, new.locality, new.farm_name, new.latitude, new.longitude)
     and exists (select 1 from public.coffee_lots where producer_id = old.id) then
    raise exception using errcode = '55000', message = 'PRODUCTOR_CON_LOTES';
  end if;
  return new;
end $$;
create trigger guard_producer before update on public.producers
  for each row execute function private.guard_producer();

create function private.guard_lot() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from public.producers where id = new.producer_id and archived_at is not null) then
    raise exception using errcode = '55000', message = 'PRODUCTOR_ARCHIVADO';
  end if;
  return new;
end $$;
create trigger guard_lot before insert on public.coffee_lots
  for each row execute function private.guard_lot();

-- crear_productor. El distribuidor responsable es la sesión; solo el administrador indica otro, activo.
create function private.crear_productor(p_clave uuid, p_distribuidor uuid, p_nombre text, p_documento text,
  p_telefono text, p_departamento text, p_provincia text, p_distrito text, p_localidad text, p_finca text,
  p_latitud text, p_longitud text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.operator_id();
  target uuid;
  v_name text := private.clean_text(p_nombre, 120, true);
  v_doc text := private.clean_text(p_documento, 20);
  v_phone text := private.clean_text(p_telefono, 30);
  v_dep text := private.clean_text(p_departamento, 80, true);
  v_prov text := private.clean_text(p_provincia, 80, true);
  v_dist text := private.clean_text(p_distrito, 80, true);
  v_loc text := private.clean_text(p_localidad, 120, true);
  v_farm text := private.clean_text(p_finca, 120);
  v_lat numeric := private.parse_decimal(p_latitud, 2, 6, false, true);
  v_lon numeric := private.parse_decimal(p_longitud, 3, 6, false, true);
  rec record;
  new_id uuid;
begin
  if p_clave is null or (v_lat is null) <> (v_lon is null) or abs(v_lat) > 90 or abs(v_lon) > 180
     or v_doc !~ '^[A-Za-z0-9-]+$' or v_phone !~ '^[0-9+() -]+$' then
    raise invalid_parameter_value;
  end if;
  if private.actor_role() = 'admin' then
    target := p_distribuidor;
    if target is null or not exists (
      select 1 from public.profiles where id = target and role = 'distributor' and is_active
    ) then raise invalid_parameter_value; end if;
  else
    if p_distribuidor is not null and p_distribuidor <> actor then raise insufficient_privilege; end if;
    target := actor;
  end if;

  -- Un mismo reintento espera al primero; después lo reconoce por su clave sin intentar escribir.
  perform pg_advisory_xact_lock(183001, hashtext(actor::text || ':' || p_clave::text));
  select p.id, p.distributor_id, p.name, p.document_number, p.phone, p.department, p.province, p.district,
         p.locality, p.farm_name, p.latitude, p.longitude into rec
    from public.producers p where p.created_by = actor and p.idempotency_key = p_clave;
  if found then
    if (rec.distributor_id, rec.name, rec.document_number, rec.phone, rec.department, rec.province, rec.district,
        rec.locality, rec.farm_name, rec.latitude, rec.longitude)
       is not distinct from (target, v_name, v_doc, v_phone, v_dep, v_prov, v_dist, v_loc, v_farm, v_lat, v_lon) then
      return rec.id;
    end if;
    raise exception using errcode = '23505', message = 'IDEMPOTENCIA_CONFLICTO';
  end if;

  insert into public.producers(distributor_id, created_by, name, document_number, phone, department, province,
    district, locality, farm_name, latitude, longitude, idempotency_key)
    values (target, actor, v_name, v_doc, v_phone, v_dep, v_prov, v_dist, v_loc, v_farm, v_lat, v_lon, p_clave)
    returning id into new_id;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, metadata)
    values (actor, 'crear_productor', 'producers', new_id, jsonb_build_object('distributor_id', target));
  return new_id;
end $$;

-- editar_productor. Contacto siempre; nombre y procedencia solo mientras no haya lotes.
create function private.editar_productor(p_id uuid, p_nombre text, p_documento text, p_telefono text,
  p_departamento text, p_provincia text, p_distrito text, p_localidad text, p_finca text,
  p_latitud text, p_longitud text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.operator_id();
  v_name text := private.clean_text(p_nombre, 120, true);
  v_doc text := private.clean_text(p_documento, 20);
  v_phone text := private.clean_text(p_telefono, 30);
  v_dep text := private.clean_text(p_departamento, 80, true);
  v_prov text := private.clean_text(p_provincia, 80, true);
  v_dist text := private.clean_text(p_distrito, 80, true);
  v_loc text := private.clean_text(p_localidad, 120, true);
  v_farm text := private.clean_text(p_finca, 120);
  v_lat numeric := private.parse_decimal(p_latitud, 2, 6, false, true);
  v_lon numeric := private.parse_decimal(p_longitud, 3, 6, false, true);
  rec record;
  changed text[];
begin
  if p_id is null or (v_lat is null) <> (v_lon is null) or abs(v_lat) > 90 or abs(v_lon) > 180
     or v_doc !~ '^[A-Za-z0-9-]+$' or v_phone !~ '^[0-9+() -]+$' then
    raise invalid_parameter_value;
  end if;
  -- Ajeno e inexistente son indistinguibles: la política no deja ver ni bloquear la fila.
  select p.id, p.name, p.document_number, p.phone, p.department, p.province, p.district, p.locality,
         p.farm_name, p.latitude, p.longitude into rec
    from public.producers p where p.id = p_id for update;
  if not found then raise insufficient_privilege; end if;

  if (rec.name, rec.department, rec.province, rec.district, rec.locality, rec.farm_name, rec.latitude, rec.longitude)
     is distinct from (v_name, v_dep, v_prov, v_dist, v_loc, v_farm, v_lat, v_lon)
     and exists (select 1 from public.coffee_lots where producer_id = p_id) then
    raise exception using errcode = '55000', message = 'PRODUCTOR_CON_LOTES';
  end if;
  select array_remove(array[
      case when rec.name is distinct from v_name then 'name' end,
      case when rec.document_number is distinct from v_doc then 'document_number' end,
      case when rec.phone is distinct from v_phone then 'phone' end,
      case when (rec.department, rec.province, rec.district, rec.locality)
        is distinct from (v_dep, v_prov, v_dist, v_loc) then 'origin' end,
      case when rec.farm_name is distinct from v_farm then 'farm_name' end,
      case when (rec.latitude, rec.longitude) is distinct from (v_lat, v_lon) then 'coordinates' end
    ], null) into changed;
  if coalesce(cardinality(changed), 0) = 0 then return; end if;

  update public.producers set name = v_name, document_number = v_doc, phone = v_phone, department = v_dep,
    province = v_prov, district = v_dist, locality = v_loc, farm_name = v_farm, latitude = v_lat, longitude = v_lon
    where id = p_id;
  if not found then raise insufficient_privilege; end if;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, metadata)
    values (actor, 'editar_productor', 'producers', p_id, jsonb_build_object('changed', to_jsonb(changed)));
end $$;

-- archivar_productor. Archivar impide lotes nuevos; restaurar lo permite de nuevo. Repetir no cambia nada.
create function private.archivar_productor(p_id uuid, p_archivar boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.operator_id();
  was_archived timestamptz;
begin
  if p_id is null or p_archivar is null then raise invalid_parameter_value; end if;
  select archived_at into was_archived from public.producers where id = p_id for update;
  if not found then raise insufficient_privilege; end if;
  if (was_archived is not null) = p_archivar then return; end if;
  update public.producers set archived_at = case when p_archivar then clock_timestamp() end where id = p_id;
  if not found then raise insufficient_privilege; end if;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, metadata)
    values (actor, 'archivar_productor', 'producers', p_id, jsonb_build_object('archived', p_archivar));
end $$;

-- recibir_lote. Única vía que crea un lote y su entrada inicial, en una sola transacción.
-- El peso llega como texto y se valida antes de convertirlo (diseño 5.1).
create function private.recibir_lote(p_clave uuid, p_productor uuid, p_variedad text, p_proceso text,
  p_cosecha date, p_recibido_en timestamptz, p_peso text, p_notas text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.operator_id();
  v_variety text := private.clean_text(p_variedad, 80, true);
  v_notes text := private.clean_text(p_notas, 1000, false, true);
  v_weight numeric := private.parse_decimal(p_peso, 9, 3, true);
  v_day date;
  rec record;
  prod record;
  lot_id uuid;
  lot_code text;
  lot_weight numeric;
  entry_weight numeric;
begin
  if p_clave is null or p_productor is null or p_proceso is null or p_proceso not in ('washed', 'natural', 'honey')
     or v_weight <= 0 or p_recibido_en is null or p_recibido_en > now() or p_recibido_en < timestamptz '2000-01-01 00:00-05'
     or p_cosecha < date '2000-01-01'
     or p_cosecha > (p_recibido_en at time zone 'America/Lima')::date then
    raise invalid_parameter_value;
  end if;
  v_day := (p_recibido_en at time zone 'America/Lima')::date;

  perform pg_advisory_xact_lock(183002, hashtext(actor::text || ':' || p_clave::text));
  -- Reintento: la clave identifica la entrada que creó el lote.
  select m.lot_id, m.movement_type into rec from public.inventory_movements m
    where m.performed_by = actor and m.idempotency_key = p_clave;
  if found then
    if rec.movement_type = 'entry' and exists (
      select 1 from public.coffee_lots l
      where l.id = rec.lot_id and l.producer_id = p_productor and l.variety = v_variety
        and l.harvest_date is not distinct from p_cosecha and l.received_at = p_recibido_en
        and l.process_type = p_proceso and l.received_weight_kg = v_weight and l.notes is not distinct from v_notes
    ) then
      select l.id, l.code into lot_id, lot_code from public.coffee_lots l where l.id = rec.lot_id;
      return jsonb_build_object('id', lot_id, 'code', lot_code);
    end if;
    raise exception using errcode = '23505', message = 'IDEMPOTENCIA_CONFLICTO';
  end if;

  -- Bloqueo compartido: archivar o editar el productor espera a que termine esta recepción.
  select p.distributor_id, p.archived_at into prod from public.producers p where p.id = p_productor for share;
  if not found then raise insufficient_privilege; end if;
  if prod.archived_at is not null then
    raise exception using errcode = '55000', message = 'PRODUCTOR_ARCHIVADO';
  end if;
  if not exists (select 1 from public.profiles where id = prod.distributor_id and role = 'distributor' and is_active) then
    raise exception using errcode = '55000', message = 'DISTRIBUIDOR_INACTIVO';
  end if;

  for attempt in 1..8 loop
    begin
      insert into public.coffee_lots(code, producer_id, distributor_id, variety, harvest_date, received_at,
        process_type, received_weight_kg, notes)
        values (private.new_lot_code(v_day), p_productor, prod.distributor_id, v_variety, p_cosecha, p_recibido_en,
          p_proceso, v_weight, v_notes)
        returning id, code, received_weight_kg into lot_id, lot_code, lot_weight;
      exit;
    exception when unique_violation then
      declare conflict text;
      begin
        get stacked diagnostics conflict = constraint_name;
        if conflict is distinct from 'coffee_lots_code_key' then raise; end if;
      end;
    end;
  end loop;
  if lot_id is null then
    raise exception using errcode = '55000', message = 'CODIGO_NO_DISPONIBLE';
  end if;

  -- La entrada repite exactamente el peso almacenado, sin recalcularlo ni redondearlo.
  insert into public.inventory_movements(lot_id, movement_type, quantity_kg, performed_by, idempotency_key)
    values (lot_id, 'entry', lot_weight, actor, p_clave)
    returning quantity_kg into entry_weight;
  if entry_weight is distinct from lot_weight or lot_weight is distinct from v_weight then
    raise exception using errcode = '55000', message = 'PESO_ENTRADA_DISCREPANTE';
  end if;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, metadata)
    values (actor, 'recibir_lote', 'coffee_lots', lot_id,
      jsonb_build_object('producer_id', p_productor, 'code', lot_code));
  return jsonb_build_object('id', lot_id, 'code', lot_code);
end $$;

-- evaluar_lote. Siempre añade una fila. Lo no medido queda NULL y nada se certifica.
create function private.evaluar_lote(p_clave uuid, p_lote uuid, p_humedad text, p_defectos text, p_puntaje text,
  p_clasificacion text, p_observaciones text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.operator_id();
  v_moisture numeric := private.parse_decimal(p_humedad, 3, 2);
  v_defects numeric := private.parse_decimal(p_defectos, 3, 2);
  v_score numeric := private.parse_decimal(p_puntaje, 3, 2);
  v_class text := private.clean_text(p_clasificacion, 80);
  v_obs text := private.clean_text(p_observaciones, 1000, false, true);
  rec record;
  new_id uuid;
begin
  if p_clave is null or p_lote is null or v_moisture > 100 or v_defects > 100 or v_score > 100
     or num_nonnulls(v_moisture, v_defects, v_score, v_class, v_obs) = 0 then
    raise invalid_parameter_value;
  end if;
  if not exists (select 1 from public.coffee_lots where id = p_lote) then raise insufficient_privilege; end if;

  perform pg_advisory_xact_lock(183003, hashtext(actor::text || ':' || p_clave::text));
  select q.id, q.lot_id, q.moisture_percent, q.defect_percent, q.cupping_score, q.classification, q.observations
    into rec from public.quality_assessments q where q.assessed_by = actor and q.idempotency_key = p_clave;
  if found then
    if (rec.lot_id, rec.moisture_percent, rec.defect_percent, rec.cupping_score, rec.classification, rec.observations)
       is not distinct from (p_lote, v_moisture, v_defects, v_score, v_class, v_obs) then
      return rec.id;
    end if;
    raise exception using errcode = '23505', message = 'IDEMPOTENCIA_CONFLICTO';
  end if;

  insert into public.quality_assessments(lot_id, assessed_by, moisture_percent, defect_percent, cupping_score,
    classification, observations, idempotency_key)
    values (p_lote, actor, v_moisture, v_defects, v_score, v_class, v_obs, p_clave)
    returning id into new_id;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, metadata)
    values (actor, 'evaluar_lote', 'quality_assessments', new_id, jsonb_build_object('lot_id', p_lote));
  return new_id;
end $$;

-- Las funciones se crean como postgres y pasan a ct_ops dentro de la misma transacción.
alter function private.clean_text(text, int, boolean, boolean) owner to ct_ops;
alter function private.parse_decimal(text, int, int, boolean, boolean) owner to ct_ops;
alter function private.new_lot_code(date) owner to ct_ops;
alter function private.operator_id() owner to ct_ops;
alter function private.guard_producer() owner to ct_ops;
alter function private.guard_lot() owner to ct_ops;
revoke all on function private.clean_text(text, int, boolean, boolean), private.parse_decimal(text, int, int, boolean, boolean),
  private.new_lot_code(date), private.operator_id(), private.guard_producer(), private.guard_lot()
  from public, anon, authenticated, service_role;

alter function private.crear_productor(uuid, uuid, text, text, text, text, text, text, text, text, text, text) owner to ct_ops;
alter function private.editar_productor(uuid, text, text, text, text, text, text, text, text, text, text) owner to ct_ops;
alter function private.archivar_productor(uuid, boolean) owner to ct_ops;
alter function private.recibir_lote(uuid, uuid, text, text, date, timestamptz, text, text) owner to ct_ops;
alter function private.evaluar_lote(uuid, uuid, text, text, text, text, text) owner to ct_ops;

create function public.crear_productor(p_clave uuid, p_distribuidor uuid, p_nombre text, p_documento text,
  p_telefono text, p_departamento text, p_provincia text, p_distrito text, p_localidad text, p_finca text,
  p_latitud text, p_longitud text) returns uuid
language sql security invoker set search_path = '' as $$
  select private.crear_productor(p_clave, p_distribuidor, p_nombre, p_documento, p_telefono, p_departamento,
    p_provincia, p_distrito, p_localidad, p_finca, p_latitud, p_longitud)
$$;
create function public.editar_productor(p_id uuid, p_nombre text, p_documento text, p_telefono text,
  p_departamento text, p_provincia text, p_distrito text, p_localidad text, p_finca text,
  p_latitud text, p_longitud text) returns void
language sql security invoker set search_path = '' as $$
  select private.editar_productor(p_id, p_nombre, p_documento, p_telefono, p_departamento, p_provincia,
    p_distrito, p_localidad, p_finca, p_latitud, p_longitud)
$$;
create function public.archivar_productor(p_id uuid, p_archivar boolean) returns void
language sql security invoker set search_path = '' as $$
  select private.archivar_productor(p_id, p_archivar)
$$;
create function public.recibir_lote(p_clave uuid, p_productor uuid, p_variedad text, p_proceso text,
  p_cosecha date, p_recibido_en timestamptz, p_peso text, p_notas text) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.recibir_lote(p_clave, p_productor, p_variedad, p_proceso, p_cosecha, p_recibido_en, p_peso, p_notas)
$$;
create function public.evaluar_lote(p_clave uuid, p_lote uuid, p_humedad text, p_defectos text, p_puntaje text,
  p_clasificacion text, p_observaciones text) returns uuid
language sql security invoker set search_path = '' as $$
  select private.evaluar_lote(p_clave, p_lote, p_humedad, p_defectos, p_puntaje, p_clasificacion, p_observaciones)
$$;

revoke all on function
  public.crear_productor(uuid, uuid, text, text, text, text, text, text, text, text, text, text),
  private.crear_productor(uuid, uuid, text, text, text, text, text, text, text, text, text, text),
  public.editar_productor(uuid, text, text, text, text, text, text, text, text, text, text),
  private.editar_productor(uuid, text, text, text, text, text, text, text, text, text, text),
  public.archivar_productor(uuid, boolean), private.archivar_productor(uuid, boolean),
  public.recibir_lote(uuid, uuid, text, text, date, timestamptz, text, text),
  private.recibir_lote(uuid, uuid, text, text, date, timestamptz, text, text),
  public.evaluar_lote(uuid, uuid, text, text, text, text, text),
  private.evaluar_lote(uuid, uuid, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.crear_productor(uuid, uuid, text, text, text, text, text, text, text, text, text, text),
  private.crear_productor(uuid, uuid, text, text, text, text, text, text, text, text, text, text),
  public.editar_productor(uuid, text, text, text, text, text, text, text, text, text, text),
  private.editar_productor(uuid, text, text, text, text, text, text, text, text, text, text),
  public.archivar_productor(uuid, boolean), private.archivar_productor(uuid, boolean),
  public.recibir_lote(uuid, uuid, text, text, date, timestamptz, text, text),
  private.recibir_lote(uuid, uuid, text, text, date, timestamptz, text, text),
  public.evaluar_lote(uuid, uuid, text, text, text, text, text),
  private.evaluar_lote(uuid, uuid, text, text, text, text, text)
  to authenticated;

revoke create on schema private from ct_ops;
revoke ct_ops from postgres;
commit;
