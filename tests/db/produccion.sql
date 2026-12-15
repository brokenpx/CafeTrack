-- Fase 3 (F3, S06/S07/S11/S14/S15/S23 para las cinco operaciones nuevas). Solo en el clúster desechable.
-- Actores: 1 administrador, 9 administrador 2, 2 = D1, 3 = D2, 4 = C1, 5 = C2, 6 comprador inactivo, 7 sin perfil.
-- Las acciones se ejecutan con las identidades reales (authenticated o ct_ops); la comprobación del estado se
-- hace como propietario. Datos ficticios. Los casos de atomicidad y colisión de código se revierten.

-- Ayudantes. test.run devuelve el primer valor; test.err devuelve 'ok' o 'SQLSTATE:mensaje' y revierte el intento.
create function test.run(actor int, cmd text, role_name text default 'authenticated') returns text
language plpgsql as $$
declare result text;
begin
  if actor > 0 then perform test.claims(actor); end if;
  execute 'set role ' || quote_ident(role_name);
  execute cmd into result;
  execute 'reset role';
  return result;
end $$;
create function test.err(actor int, cmd text, role_name text default 'authenticated') returns text
language plpgsql as $$
begin
  if actor > 0 then perform test.claims(actor); end if;
  execute 'set role ' || quote_ident(role_name);
  begin
    execute cmd;
    execute 'reset role';
    return 'ok';
  exception when others then
    execute 'reset role';
    return sqlstate || ':' || sqlerrm;
  end;
end $$;
-- Huella de todo lo que escriben las cinco operaciones. Debe permanecer igual tras un rechazo.
create function test.world() returns text language sql security definer set search_path = '' as $$
  select md5((select coalesce(string_agg(t::text, '|' order by t.id), '') from public.producers t)
    || (select coalesce(string_agg(t::text, '|' order by t.id), '') from public.coffee_lots t)
    || (select coalesce(string_agg(t::text, '|' order by t.id), '') from public.quality_assessments t)
    || (select coalesce(string_agg(t::text, '|' order by t.id), '') from public.inventory_movements t)
    || (select coalesce(string_agg(t::text, '|' order by t.id), '') from public.audit_logs t))
$$;
-- Constructores de llamadas. sch = 'public' (RPC) o 'private' (firma delegada, S15/S23).
create function test.np(key uuid, dist uuid default null, nombre text default 'Productor ficticio',
  doc text default null, tel text default null, dep text default 'Cusco', prov text default 'La Convención',
  dis text default 'Echarati', loc text default 'Kepashiato', finca text default null,
  lat text default null, lon text default null, sch text default 'public') returns text language sql as $$
  select format('select %s.crear_productor(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)', sch, key, dist, nombre, doc, tel,
    dep, prov, dis, loc, finca, lat, lon)
$$;
create function test.ep(id uuid, nombre text default 'Productor ficticio', doc text default null,
  tel text default null, dep text default 'Cusco', prov text default 'La Convención', dis text default 'Echarati',
  loc text default 'Kepashiato', finca text default null, lat text default null, lon text default null,
  sch text default 'public') returns text language sql as $$
  select format('select %s.editar_productor(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)', sch, id, nombre, doc, tel,
    dep, prov, dis, loc, finca, lat, lon)
$$;
create function test.ap(id uuid, archivar boolean, sch text default 'public') returns text language sql as $$
  select format('select %s.archivar_productor(%L,%L)', sch, id, archivar)
$$;
create function test.rl(key uuid, prod uuid, variedad text default 'Typica', proceso text default 'washed',
  cosecha date default null, recibido timestamptz default null, peso text default '12.345',
  notas text default null, sch text default 'public') returns text language sql as $$
  select format('select %s.recibir_lote(%L,%L,%L,%L,%L,%L,%L,%L)', sch, key, prod, variedad, proceso, cosecha,
    coalesce(recibido, current_setting('test.recv')::timestamptz), peso, notas)
$$;
create function test.ev(key uuid, lote uuid, hum text default null, def text default null, pts text default null,
  cls text default null, obs text default null, sch text default 'public') returns text language sql as $$
  select format('select %s.evaluar_lote(%L,%L,%L,%L,%L,%L,%L)', sch, key, lote, hum, def, pts, cls, obs)
$$;
grant execute on function test.run(int,text,text), test.err(int,text,text) to ct_ops;
select test.ok(true, 'ayudantes de la fase 3');

select date_trunc('minute', now() - interval '1 day') as recv \gset
select set_config('test.recv', :'recv', false);
select ((now() at time zone 'America/Lima')::date - 40) as harv \gset
select to_char(:'recv'::timestamptz at time zone 'America/Lima', 'YYYYMMDD') as recv_day \gset

-- ===== Productores =====
select gen_random_uuid() as kp1 \gset
select test.run(2, test.np(:'kp1', nombre => '  Productor ficticio uno ', doc => 'A-12345678', tel => '+51 999 888 777',
  finca => 'Finca ficticia', lat => '-12.046374', lon => '-77.042793')) as p1 \gset
select test.ok((select distributor_id = test.id(2) and created_by = test.id(2) and name = 'Productor ficticio uno'
  and idempotency_key = :'kp1' and latitude = -12.046374 and longitude = -77.042793 and archived_at is null
  from public.producers where id = :'p1'), 'F3 el distribuidor responsable sale de la sesión y el texto se normaliza');
select test.ok((select count(*) = 1 and bool_and(actor_id = test.id(2) and metadata = jsonb_build_object('distributor_id', test.id(2)))
  from public.audit_logs where entity_id = :'p1' and action = 'crear_productor'), 'F3 una auditoría sin datos personales');
-- Reintento idéntico: mismo productor, sin filas ni auditoría nuevas. Misma clave con otro contenido: conflicto.
select test.world() as w \gset
select test.ok(test.run(2, test.np(:'kp1', nombre => 'Productor ficticio uno', doc => 'A-12345678', tel => '+51 999 888 777',
  finca => 'Finca ficticia', lat => '-12.046374', lon => '-77.042793')) = :'p1', 'F3 reintento idéntico devuelve el productor');
select test.ok(test.world() = :'w', 'F3 el reintento no escribe');
select test.ok(test.err(2, test.np(:'kp1', nombre => 'Otro nombre')) = '23505:IDEMPOTENCIA_CONFLICTO', 'F3 clave reutilizada con otros datos');
select test.ok(test.world() = :'w', 'F3 el conflicto no escribe');

-- D1 no elige otro responsable. D1 puede nombrarse a sí mismo. El administrador debe indicar un distribuidor activo.
select test.ok(test.err(2, test.np(gen_random_uuid(), dist => test.id(3))) = '42501:insufficient_privilege', 'F3 D1 no crea para D2');
select test.ok(test.run(2, test.np(gen_random_uuid(), dist => test.id(2), nombre => 'Productor propio ficticio')) is not null, 'F3 D1 puede indicarse a sí mismo');
select test.ok(test.err(1, test.np(gen_random_uuid())) = '22023:invalid_parameter_value', 'F3 administrador sin distribuidor');
select test.ok(test.err(1, test.np(gen_random_uuid(), dist => test.id(4))) = '22023:invalid_parameter_value', 'F3 el responsable debe ser distribuidor');
select test.ok(test.err(1, test.np(gen_random_uuid(), dist => gen_random_uuid())) = '22023:invalid_parameter_value', 'F3 distribuidor inexistente');
select gen_random_uuid() as kpa \gset
select test.run(1, test.np(:'kpa', dist => test.id(3), nombre => 'Productor de D2 ficticio')) as pa \gset
select test.ok((select distributor_id = test.id(3) and created_by = test.id(1) from public.producers where id = :'pa'), 'F3 el administrador crea para D2');

-- Sin rol operativo: comprador, comprador inactivo, sin perfil, anónimo y sesión sin identidad.
select test.world() as w \gset
select test.ok(test.err(a, test.np(gen_random_uuid())) = '42501:insufficient_privilege', 'F3 sin rol operativo '||a) from unnest(array[4,5,6,7]) a;
select test.ok(test.err(0, test.np(gen_random_uuid()), 'anon') like '42501:%', 'F3 anónimo');
select test.ok(test.world() = :'w', 'F3 los rechazos de acceso no escriben');

-- Datos inválidos: ningún rechazo escribe ni audita. Cada caso se rechaza con 22023.
select test.world() as w \gset
select test.ok(test.err(2, test.np(gen_random_uuid(), nombre => n)) = '22023:invalid_parameter_value', 'F3 nombre inválido')
  from unnest(array['', '   ', repeat('x', 121), 'Con'||chr(7)||'control', 'Con'||chr(10)||'salto']) n;
select test.ok(test.err(2, test.np(gen_random_uuid(), doc => d)) = '22023:invalid_parameter_value', 'F3 documento inválido '||d)
  from unnest(array['12 345', 'ab#', repeat('1', 21)]) d;
select test.ok(test.err(2, test.np(gen_random_uuid(), tel => t)) = '22023:invalid_parameter_value', 'F3 teléfono inválido '||t)
  from unnest(array['abc', '9'||chr(0x2003)||'9', repeat('9', 31)]) t;
select test.ok(test.err(2, test.np(gen_random_uuid(), dep => ''))= '22023:invalid_parameter_value', 'F3 departamento obligatorio');
select test.ok(test.err(2, test.np(gen_random_uuid(), lat => la, lon => lo)) = '22023:invalid_parameter_value',
  'F3 coordenadas inválidas '||coalesce(la,'-')||'/'||coalesce(lo,'-'))
  from (values ('-12.04', null), (null, '-77.04'), ('91', '10'), ('-90.000001', '10'), ('10', '181'), ('10', '-180.1'),
    ('10.1234567', '10'), ('1e1', '10'), ('+10', '10'), ('10,5', '10'), ('abc', 'def')) v(la, lo);
select test.ok(test.run(2, test.np(gen_random_uuid(), nombre => 'Límite ficticio', lat => '-90', lon => '180')) is not null, 'F3 coordenadas en el límite');
select test.world() as w2 \gset
select test.ok(test.world() = :'w2' and :'w' <> :'w2', 'F3 solo el caso válido escribió');

-- Edición. Contacto siempre; nombre y procedencia solo sin lotes. Sin cambios no audita.
select count(*) as audits from public.audit_logs where entity_id = :'p1' \gset
select test.run(2, test.ep(:'p1', nombre => 'Productor ficticio uno', doc => 'A-12345678', tel => '+51 999 000 111',
  finca => 'Finca ficticia', lat => '-12.046374', lon => '-77.042793')) as _ \gset
select test.ok((select phone = '+51 999 000 111' from public.producers where id = :'p1')
  and (select count(*) = :audits + 1 from public.audit_logs where entity_id = :'p1')
  and (select count(*) = 1 and bool_and(metadata = jsonb_build_object('changed', jsonb_build_array('phone')))
       from public.audit_logs where entity_id = :'p1' and action = 'editar_productor'), 'F3 editar contacto audita solo el campo cambiado');
select test.world() as w \gset
select test.run(2, test.ep(:'p1', nombre => 'Productor ficticio uno', doc => 'A-12345678', tel => '+51 999 000 111',
  finca => 'Finca ficticia', lat => '-12.046374', lon => '-77.042793')) as _ \gset
select test.ok(test.world() = :'w', 'F3 editar sin cambios no escribe');
select test.ok(test.err(3, test.ep(:'p1', nombre => 'Robado')) = '42501:insufficient_privilege', 'F3 D2 no edita a D1');
select test.ok(test.err(2, test.ep(gen_random_uuid(), nombre => 'Robado')) = '42501:insufficient_privilege', 'F3 inexistente = ajeno');
select test.ok(test.err(2, test.ep(:'pa', nombre => 'Robado')) = '42501:insufficient_privilege', 'F3 D1 no edita lo que el administrador creó para D2');
select test.ok(test.err(4, test.ep(:'p1')) = '42501:insufficient_privilege', 'F3 comprador no edita');
select test.ok(test.err(2, test.ep(:'p1', nombre => '')) = '22023:invalid_parameter_value', 'F3 edición inválida');
select test.run(2, test.ep(:'p1', nombre => 'Productor ficticio uno', doc => 'A-12345678', tel => '+51 999 000 111',
  finca => 'Finca corregida', lat => '-12.046374', lon => '-77.042793')) as _ \gset
select test.ok((select farm_name = 'Finca corregida' from public.producers where id = :'p1'), 'F3 procedencia editable sin lotes');
-- Archivar y restaurar.
select gen_random_uuid() as kp2 \gset
select test.run(2, test.np(:'kp2', nombre => 'Productor para archivar ficticio')) as p2 \gset
select test.run(2, test.ap(:'p2', true)) as _ \gset
select test.ok((select archived_at is not null from public.producers where id = :'p2'), 'F3 archivar');
select test.world() as w \gset
select test.run(2, test.ap(:'p2', true)) as _ \gset
select test.ok(test.world() = :'w', 'F3 archivar dos veces no audita');
select test.ok(test.err(3, test.ap(:'p2', false)) = '42501:insufficient_privilege', 'F3 D2 no restaura a D1');
select test.ok(test.err(2, test.ap(gen_random_uuid(), true)) = '42501:insufficient_privilege', 'F3 archivar inexistente');
select test.ok(test.err(2, test.ap(:'p2', null)) = '22023:invalid_parameter_value', 'F3 archivar sin valor');

-- ===== Recepción de lotes (F3) =====
-- Un productor archivado no recibe lotes; al restaurarlo, sí.
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'p2')) = '55000:PRODUCTOR_ARCHIVADO', 'F3 productor archivado no recibe lotes');
-- 12.345 kg: un lote y una única entrada con el mismo ID y exactamente el mismo peso.
select gen_random_uuid() as kl1 \gset
select test.run(2, test.rl(:'kl1', :'p1', cosecha => :'harv', notas => 'Nota ficticia')) as r1 \gset
select (:'r1'::jsonb ->> 'id') as l1, (:'r1'::jsonb ->> 'code') as c1 \gset
select test.ok((select count(*) = 1 and bool_and(l.received_weight_kg = 12.345 and l.distributor_id = test.id(2)
    and l.producer_id = :'p1' and l.variety = 'Typica' and l.process_type = 'washed' and l.status = 'activo'
    and not l.is_published and l.price_per_kg is null and l.notes = 'Nota ficticia' and l.harvest_date = :'harv'
    and l.code ~ ('^LT-' || :'recv_day' || '-[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$')) from public.coffee_lots l where l.id = :'l1'),
  'F3 lote: peso exacto, responsable del productor, código generado, sin oferta');
select test.ok((select count(*) = 1 and bool_and(m.quantity_kg = 12.345 and m.quantity_kg = l.received_weight_kg
    and m.movement_type = 'entry' and m.performed_by = test.id(2) and m.idempotency_key = :'kl1' and m.order_id is null)
  from public.inventory_movements m join public.coffee_lots l on l.id = m.lot_id where m.lot_id = :'l1'), 'F3 una sola entrada con el mismo peso');
select test.ok((select count(*) = 1 from public.audit_logs where entity_id = :'l1' and action = 'recibir_lote'
    and metadata = jsonb_build_object('producer_id', :'p1', 'code', :'c1')), 'F3 recepción auditada una vez');
-- Reintento idéntico.
select test.world() as w \gset
select test.ok(test.run(2, test.rl(:'kl1', :'p1', cosecha => :'harv', notas => 'Nota ficticia')) ::jsonb = :'r1'::jsonb, 'F3 reintento devuelve el mismo lote y código');
select test.ok(test.world() = :'w', 'F3 el reintento no duplica lote, entrada ni auditoría');
select test.ok(test.err(2, test.rl(:'kl1', :'p1', cosecha => :'harv', notas => 'Nota ficticia', peso => '12.346')) = '23505:IDEMPOTENCIA_CONFLICTO', 'F3 mismo reintento con otro peso');
select test.ok(test.err(2, test.rl(:'kl1', :'p1', cosecha => :'harv', notas => 'Otra nota')) = '23505:IDEMPOTENCIA_CONFLICTO', 'F3 mismo reintento con otras notas');
select test.ok(test.err(2, test.rl(:'kl1', :'p1', variedad => 'Caturra', cosecha => :'harv', notas => 'Nota ficticia')) = '23505:IDEMPOTENCIA_CONFLICTO', 'F3 mismo reintento con otra variedad');
select test.ok(test.world() = :'w', 'F3 los conflictos no escriben');
-- Pesos válidos: se guardan exactamente y la entrada los repite.
select test.ok(test.run(2, test.rl(gen_random_uuid(), :'p1', variedad => 'PESOS', peso => w)) is not null, 'F3 peso válido '||w)
  from unnest(array['12', '0.001', '999999999.999', '0012.50', '000000000012.5']) w;
select test.ok((select count(*) = 5 and bool_and(m.quantity_kg = l.received_weight_kg)
    and array_agg(l.received_weight_kg order by l.received_weight_kg) = array[0.001, 12, 12.5, 12.5, 999999999.999]::numeric[]
  from public.coffee_lots l join public.inventory_movements m on m.lot_id = l.id and m.movement_type = 'entry'
  where l.variety = 'PESOS'), 'F3 pesos válidos exactos y entradas iguales');
-- Pesos inválidos: ni lote, ni entrada, ni auditoría.
select test.world() as w \gset
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'p1', peso => w)) = '22023:invalid_parameter_value',
  'F3 peso inválido «'||coalesce(w, 'NULL')||'»')
  from unnest(array['12.3456', '12.3450', '0', '0.000', '00.000', '-1', '-0.5', 'NaN', 'Infinity', '-Infinity', '1e2', '1E2',
    '1000000000', '1000000000.5', '', ' 12', '12 ', '12,5', '+5', '.5', '5.', '1.2.3', 'doce', chr(65297)||chr(65298),
    '12'||chr(10), null]::text[]) w;
select test.ok(test.world() = :'w', 'F3 ningún peso inválido deja filas');
-- Otros parámetros inválidos.
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'p1', proceso => p)) = '22023:invalid_parameter_value', 'F3 proceso inválido '||coalesce(p, 'NULL'))
  from unnest(array['tostado', 'lavado', 'WASHED', '', null]::text[]) p;
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'p1', variedad => v)) = '22023:invalid_parameter_value', 'F3 variedad inválida')
  from unnest(array['', '  ', repeat('v', 81)]) v;
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'p1', notas => repeat('n', 1001))) = '22023:invalid_parameter_value', 'F3 notas demasiado largas');
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'p1', recibido => now() + interval '1 day')) = '22023:invalid_parameter_value', 'F3 recepción futura');
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'p1', recibido => timestamptz '1999-12-31 00:00-05')) = '22023:invalid_parameter_value', 'F3 recepción anterior a 2000');
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'p1', cosecha => (:'recv'::timestamptz at time zone 'America/Lima')::date + 1)) = '22023:invalid_parameter_value', 'F3 cosecha posterior a la recepción');
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'p1', cosecha => date '1999-12-31')) = '22023:invalid_parameter_value', 'F3 cosecha anterior a 2000');
select test.ok(test.err(2, test.rl(null, :'p1')) = '22023:invalid_parameter_value', 'F3 clave nula');
select test.ok(test.err(2, format('select public.recibir_lote(%L,%L,%L,%L,null,null,%L,null)', gen_random_uuid(), :'p1', 'V', 'washed', '1')) = '22023:invalid_parameter_value', 'F3 fecha de recepción nula');
select test.ok(test.world() = :'w', 'F3 los parámetros inválidos no dejan filas');
-- Referencias cruzadas: productor de otro distribuidor, inexistente y sin rol operativo.
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'pa')) = '42501:insufficient_privilege', 'F3 D1 con productor de D2');
select test.ok(test.err(3, test.rl(gen_random_uuid(), :'p1')) = '42501:insufficient_privilege', 'F3 D2 con productor de D1');
select test.ok(test.err(2, test.rl(gen_random_uuid(), gen_random_uuid())) = '42501:insufficient_privilege', 'F3 productor inexistente = ajeno');
select test.ok(test.err(a, test.rl(gen_random_uuid(), :'p1')) = '42501:insufficient_privilege', 'F3 sin rol operativo recibe lote '||a) from unnest(array[4,5,6,7]) a;
select test.ok(test.err(0, test.rl(gen_random_uuid(), :'p1'), 'anon') like '42501:%', 'F3 anónimo no recibe lotes');
select test.ok(test.world() = :'w', 'F3 las referencias cruzadas no dejan filas');
-- El administrador recibe un lote del productor de D1: el responsable del lote sigue siendo D1.
select test.run(1, test.rl(gen_random_uuid(), :'p1', variedad => 'ADMIN')) ::jsonb ->> 'id' as la \gset
select test.ok((select l.distributor_id = test.id(2) and m.performed_by = test.id(1) and m.quantity_kg = l.received_weight_kg
  from public.coffee_lots l join public.inventory_movements m on m.lot_id = l.id where l.id = :'la'), 'F3 el lote del administrador pertenece al distribuidor del productor');
-- Restaurar el productor archivado.
select test.run(2, test.ap(:'p2', false)) as _ \gset
select test.run(2, test.rl(gen_random_uuid(), :'p2', variedad => 'RESTAURADO')) as _ \gset
select test.ok((select count(*) = 1 from public.coffee_lots where producer_id = :'p2'), 'F3 el productor restaurado recibe lotes');
-- Distribuidor inactivo: el administrador no recibe lotes a su nombre.
select test.run(1, test.rl(gen_random_uuid(), :'pa', variedad => 'ACTIVO')) as _ \gset
-- Sin tocar updated_at: de lo contrario la sesión simulada de D2 dejaría de ser válida (identity_self).
alter table public.profiles disable trigger guard_profile;
alter table public.profiles disable trigger touch;
update public.profiles set is_active = false where id = test.id(3);
select test.ok(test.err(1, test.rl(gen_random_uuid(), :'pa')) = '55000:DISTRIBUIDOR_INACTIVO', 'F3 distribuidor inactivo');
select test.ok(test.err(3, test.rl(gen_random_uuid(), :'pa')) = '42501:insufficient_privilege', 'F3 distribuidor inactivo no opera');
update public.profiles set is_active = true where id = test.id(3);
alter table public.profiles enable trigger touch;
alter table public.profiles enable trigger guard_profile;
-- D2 posee el productor ficticio de fixtures.sql y el que creó el administrador.
select test.ok(test.run(3, $c$select count(*) from public.producers$c$) = '2', 'F3 D2 vuelve a operar tras reactivarse');

-- Atomicidad: si falla cualquiera de las dos inserciones no queda lote, entrada ni auditoría.
create function test.boom() returns trigger language plpgsql as $$
begin raise exception 'fallo simulado' using errcode = 'P0042'; end $$;
grant execute on function test.boom() to ct_ops;
select test.world() as w \gset
create trigger boom before insert on public.inventory_movements for each row execute function test.boom();
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'p1', variedad => 'ATOMICO')) = 'P0042:fallo simulado', 'F3 falla la entrada');
drop trigger boom on public.inventory_movements;
select test.ok(test.world() = :'w', 'F3 sin lote, entrada ni auditoría si falla la entrada');
create trigger boom before insert on public.coffee_lots for each row execute function test.boom();
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'p1', variedad => 'ATOMICO')) = 'P0042:fallo simulado', 'F3 falla el lote');
drop trigger boom on public.coffee_lots;
create trigger boom before insert on public.audit_logs for each row execute function test.boom();
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'p1', variedad => 'ATOMICO')) = 'P0042:fallo simulado', 'F3 falla la auditoría');
drop trigger boom on public.audit_logs;
select test.ok(test.world() = :'w', 'F3 sin lote ni entrada si falla la auditoría');
-- Reintento tras un fallo con la misma clave: se ejecuta de nuevo y no duplica.
select gen_random_uuid() as kr \gset
create trigger boom before insert on public.inventory_movements for each row execute function test.boom();
select test.ok(test.err(2, test.rl(:'kr', :'p1', variedad => 'REINTENTO')) = 'P0042:fallo simulado', 'F3 primer intento falla');
drop trigger boom on public.inventory_movements;
select test.run(2, test.rl(:'kr', :'p1', variedad => 'REINTENTO')) as _ \gset
select test.run(2, test.rl(:'kr', :'p1', variedad => 'REINTENTO')) as _ \gset
select test.ok((select count(*) = 1 from public.coffee_lots where variety = 'REINTENTO')
  and (select count(*) = 1 from public.inventory_movements where idempotency_key = :'kr'), 'F3 el reintento tras un fallo crea una sola recepción');

-- Discrepancia de peso bajo las políticas de ct_ops: el primer movimiento de entrada con otro peso se rechaza
-- por la condición de 7.4, sin intervención del índice de entrada única. El control positivo usa el peso exacto.
begin;
select test.claims(2);
set role ct_ops;
insert into public.coffee_lots(code, producer_id, distributor_id, variety, received_at, process_type, received_weight_kg)
  values ('TEST-DISC-1', :'p1', test.id(2), 'DISC', now() - interval '1 hour', 'washed', 12.345);
select test.ok(not exists (select 1 from public.inventory_movements m join public.coffee_lots l on l.id = m.lot_id where l.code = 'TEST-DISC-1'),
  'F3 el lote de la prueba aún no tiene entrada');
select test.fails($c$insert into public.inventory_movements(lot_id, movement_type, quantity_kg, performed_by, idempotency_key)
  select id, 'entry', 12.344, test.id(2), gen_random_uuid() from public.coffee_lots where code = 'TEST-DISC-1'$c$,
  '42501', null, 'new row violates row-level security policy for table "inventory_movements"');
-- Un 12.3451 literal se redondea a 12.345 al convertirse a numeric(12,3): por eso recibir_lote valida el texto
-- antes de convertir y nunca pasa por esta conversión implícita (probado arriba con '12.3450' y '12.3456').
insert into public.inventory_movements(lot_id, movement_type, quantity_kg, performed_by, idempotency_key)
  select id, 'entry', 12.345, test.id(2), gen_random_uuid() from public.coffee_lots where code = 'TEST-DISC-1';
select test.ok((select count(*) = 1 from public.inventory_movements m join public.coffee_lots l on l.id = m.lot_id where l.code = 'TEST-DISC-1'),
  'F3 control positivo con el peso exacto');
-- Con privilegios por columna, ct_ops no puede crear reservas, ajustes ni cierres aunque lo intente.
-- D1 no puede ajustar (política). Con la sesión del administrador la política pasa, pero sin la columna reason
-- (no concedida) el CHECK de ajustes lo rechaza: no existe vía de ajuste en la fase 3.
select test.denied($c$insert into public.inventory_movements(lot_id, movement_type, quantity_kg, performed_by, idempotency_key)
  select id, 'adjustment_in', 1, test.id(2), gen_random_uuid() from public.coffee_lots where code = 'TEST-DISC-1'$c$);
select test.denied($c$insert into public.inventory_movements(lot_id, movement_type, quantity_kg, performed_by, idempotency_key)
  select id, 'reservation', 1, test.id(2), gen_random_uuid() from public.coffee_lots where code = 'TEST-DISC-1'$c$, '23514');
select test.denied($c$insert into public.inventory_movements(lot_id, movement_type, quantity_kg, performed_by, idempotency_key, reason)
  select id, 'adjustment_in', 1, test.id(2), gen_random_uuid(), 'x' from public.coffee_lots where code = 'TEST-DISC-1'$c$);
reset role;
select test.claims(1);
set role ct_ops;
select test.denied($c$insert into public.inventory_movements(lot_id, movement_type, quantity_kg, performed_by, idempotency_key)
  select id, 'adjustment_out', 1, test.id(1), gen_random_uuid() from public.coffee_lots where code = 'TEST-DISC-1'$c$, '23514');
select test.denied($c$insert into public.inventory_movements(lot_id, movement_type, quantity_kg, performed_by, idempotency_key, order_id)
  select id, 'reservation', 12.345, test.id(2), gen_random_uuid(), test.id(41) from public.coffee_lots where code = 'TEST-DISC-1'$c$);
select test.denied($c$update public.coffee_lots set price_per_kg = 10 where code = 'TEST-DISC-1'$c$);
select test.denied($c$update public.coffee_lots set is_published = true where code = 'TEST-DISC-1'$c$);
select test.denied($c$delete from public.coffee_lots where code = 'TEST-DISC-1'$c$);
reset role;
rollback;
select test.ok(not exists (select 1 from public.coffee_lots where code = 'TEST-DISC-1'), 'F3 la prueba de discrepancia se revirtió');

-- Código duplicado: la restricción global lo rechaza. Un código generado que choca con el de otro
-- distribuidor (invisible por RLS) se reintenta sin error ni filtración.
select test.fails(format($c$insert into public.coffee_lots(code, producer_id, distributor_id, variety, received_at, process_type, received_weight_kg)
  values (%L, %L, test.id(2), 'DUP', now(), 'washed', 1)$c$, :'c1', :'p1'), '23505', 'coffee_lots_code_key');
select test.ok((select count(distinct code) = count(*) from public.coffee_lots), 'F3 todos los códigos generados son distintos');
begin;
create sequence test.calls;
-- D2 ya posee el código que se generará dos veces; D1 no puede verlo.
insert into public.coffee_lots(code, producer_id, distributor_id, variety, received_at, process_type, received_weight_kg)
  values ('LT-19990101-AAAAAA', :'pa', test.id(3), 'COLISION', now(), 'washed', 1);
create or replace function private.new_lot_code(p_day date) returns text language plpgsql volatile security invoker set search_path = '' as $$
begin
  if nextval('test.calls') <= 2 then return 'LT-19990101-AAAAAA'; end if;
  return 'LT-19990101-BBBBBB';
end $$;
grant usage on sequence test.calls to ct_ops;
select test.run(2, test.rl(gen_random_uuid(), :'p1', variedad => 'COLISION')) ::jsonb ->> 'code' as cc \gset
select test.ok(:'cc' = 'LT-19990101-BBBBBB' and (select count(*) = 1 from public.coffee_lots where variety = 'COLISION' and producer_id = :'p1')
  and (select count(*) = 1 from public.inventory_movements m join public.coffee_lots l on l.id = m.lot_id where l.code = 'LT-19990101-BBBBBB'),
  'F3 colisión de código con un lote ajeno: se reintenta sin error');
-- Si todos los intentos colisionan, la operación falla completa.
create or replace function private.new_lot_code(p_day date) returns text language plpgsql volatile security invoker set search_path = '' as $$
begin return 'LT-19990101-AAAAAA'; end $$;
select test.world() as wc \gset
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'p1', variedad => 'AGOTADO')) = '55000:CODIGO_NO_DISPONIBLE', 'F3 sin código disponible');
select test.ok(test.world() = :'wc', 'F3 sin código disponible no deja filas');
rollback;

-- ===== Evaluaciones de calidad =====
select gen_random_uuid() as ke1 \gset
select test.run(2, test.ev(:'ke1', :'l1', hum => '11.50', def => '3.25', pts => '84.5', cls => 'Especial declarado')) as e1 \gset
select test.ok((select moisture_percent = 11.5 and defect_percent = 3.25 and cupping_score = 84.5 and classification = 'Especial declarado'
  and observations is null and assessed_by = test.id(2) and lot_id = :'l1' and assessed_at <= now() and idempotency_key = :'ke1'
  from public.quality_assessments where id = :'e1'), 'F3 evaluación completa');
select test.ok((select count(*) = 1 and bool_and(actor_id = test.id(2) and metadata = jsonb_build_object('lot_id', :'l1'))
  from public.audit_logs where entity_id = :'e1' and action = 'evaluar_lote'), 'F3 evaluación auditada');
-- Valores no medidos quedan NULL y una evaluación posterior añade fila.
select test.run(2, test.ev(gen_random_uuid(), :'l1', cls => 'Revisión')) as e2 \gset
select test.run(2, test.ev(gen_random_uuid(), :'l1', obs => 'Solo observaciones'||chr(10)||'con salto')) as e3 \gset
select test.ok((select moisture_percent is null and defect_percent is null and cupping_score is null and observations is null
    from public.quality_assessments where id = :'e2')
  and (select moisture_percent is null and defect_percent is null and cupping_score is null and classification is null
    from public.quality_assessments where id = :'e3'), 'F3 lo no medido queda NULL');
select test.ok((select count(*) = 3 from public.quality_assessments where lot_id = :'l1'), 'F3 evaluaciones sucesivas del mismo lote');
-- Límites y formatos.
select test.run(2, test.ev(gen_random_uuid(), :'l1', hum => '0', def => '100', pts => '0.00')) as _ \gset
select test.run(2, test.ev(gen_random_uuid(), :'l1', hum => '100.00', def => '00.5', pts => '100')) as _ \gset
select test.world() as w \gset
select test.ok(test.err(2, test.ev(gen_random_uuid(), :'l1', hum => v)) = '22023:invalid_parameter_value', 'F3 humedad inválida «'||v||'»')
  from unnest(array['100.01', '101', '1000', '-1', '5.123', '5.', '.5', 'abc', '1e1', 'NaN', 'Infinity', ' 5', '5 ', '5,5', '+5']) v;
select test.ok(test.err(2, test.ev(gen_random_uuid(), :'l1', def => '100.01')) = '22023:invalid_parameter_value', 'F3 defectos fuera de rango');
select test.ok(test.err(2, test.ev(gen_random_uuid(), :'l1', pts => '100.01')) = '22023:invalid_parameter_value', 'F3 puntaje fuera de rango');
select test.ok(test.err(2, test.ev(gen_random_uuid(), :'l1')) = '22023:invalid_parameter_value', 'F3 evaluación sin ningún dato');
select test.ok(test.err(2, test.ev(gen_random_uuid(), :'l1', cls => '   ', obs => '')) = '22023:invalid_parameter_value', 'F3 evaluación solo con espacios');
select test.ok(test.err(2, test.ev(gen_random_uuid(), :'l1', cls => repeat('c', 81))) = '22023:invalid_parameter_value', 'F3 clasificación demasiado larga');
select test.ok(test.err(2, test.ev(gen_random_uuid(), :'l1', obs => repeat('o', 1001))) = '22023:invalid_parameter_value', 'F3 observaciones demasiado largas');
select test.ok(test.err(2, test.ev(null, :'l1', hum => '5')) = '22023:invalid_parameter_value', 'F3 evaluación sin clave');
select test.ok(test.world() = :'w', 'F3 las evaluaciones inválidas no escriben');
-- Reintentos.
select test.world() as w \gset
select test.ok(test.run(2, test.ev(:'ke1', :'l1', hum => '11.50', def => '3.25', pts => '84.5', cls => 'Especial declarado')) = :'e1', 'F3 reintento de evaluación');
select test.ok(test.world() = :'w', 'F3 el reintento de evaluación no escribe');
select test.ok(test.err(2, test.ev(:'ke1', :'l1', hum => '12')) = '23505:IDEMPOTENCIA_CONFLICTO', 'F3 evaluación con la clave de otra');
select test.ok(test.err(2, test.ev(:'ke1', :'la', hum => '11.50', def => '3.25', pts => '84.5', cls => 'Especial declarado')) = '23505:IDEMPOTENCIA_CONFLICTO', 'F3 misma clave en otro lote');
-- Acceso: el distribuidor ajeno, el comprador y el anónimo no evalúan. Inexistente = ajeno.
select test.ok(test.err(3, test.ev(gen_random_uuid(), :'l1', hum => '5')) = '42501:insufficient_privilege', 'F3 D2 no evalúa el lote de D1');
select test.ok(test.err(2, test.ev(gen_random_uuid(), gen_random_uuid(), hum => '5')) = '42501:insufficient_privilege', 'F3 lote inexistente = ajeno');
select test.ok(test.err(a, test.ev(gen_random_uuid(), :'l1', hum => '5')) = '42501:insufficient_privilege', 'F3 sin rol operativo evalúa '||a) from unnest(array[4,5,6,7]) a;
select test.ok(test.err(0, test.ev(gen_random_uuid(), :'l1', hum => '5'), 'anon') like '42501:%', 'F3 anónimo no evalúa');
select test.ok(test.world() = :'w', 'F3 los rechazos de evaluación no escriben');
select test.run(1, test.ev(gen_random_uuid(), :'l1', cls => 'Revisión del administrador')) as ea \gset
select test.ok((select assessed_by = test.id(1) from public.quality_assessments where id = :'ea'), 'F3 el administrador evalúa y queda como evaluador');

-- ===== Congelación de nombre y procedencia con lotes (función y disparador) =====
select test.ok(test.err(2, test.ep(:'p1', nombre => 'Nombre nuevo', doc => 'A-12345678', tel => '+51 999 000 111',
  finca => 'Finca corregida', lat => '-12.046374', lon => '-77.042793')) = '55000:PRODUCTOR_CON_LOTES', 'F3 nombre congelado con lotes');
select test.ok(test.err(2, test.ep(:'p1', nombre => 'Productor ficticio uno', doc => 'A-12345678', tel => '+51 999 000 111',
  loc => 'Otra localidad', finca => 'Finca corregida', lat => '-12.046374', lon => '-77.042793')) = '55000:PRODUCTOR_CON_LOTES', 'F3 procedencia congelada con lotes');
select test.ok(test.err(2, test.ep(:'p1', nombre => 'Productor ficticio uno', doc => 'A-12345678', tel => '+51 999 000 111',
  finca => 'Finca corregida')) = '55000:PRODUCTOR_CON_LOTES', 'F3 quitar coordenadas también es cambiar la procedencia');
select test.run(2, test.ep(:'p1', nombre => 'Productor ficticio uno', doc => 'B-87654321', tel => '+51 999 111 222',
  finca => 'Finca corregida', lat => '-12.046374', lon => '-77.042793')) as _ \gset
select test.ok((select document_number = 'B-87654321' and phone = '+51 999 111 222' from public.producers where id = :'p1'), 'F3 el contacto sigue editable con lotes');
select test.fails(format($c$update public.producers set name = 'Directo' where id = %L$c$, :'p1'), '55000', null, 'PRODUCTOR_CON_LOTES');
select test.fails(format($c$update public.producers set district = 'Directo' where id = %L$c$, :'p1'), '55000', null, 'PRODUCTOR_CON_LOTES');
select test.fails(format($c$update public.producers set distributor_id = test.id(2) where id = %L$c$, :'pa'), '42501');
select test.fails(format($c$update public.producers set created_by = test.id(3) where id = %L$c$, :'pa'), '42501');
select test.fails(format($c$update public.producers set idempotency_key = gen_random_uuid() where id = %L$c$, :'pa'), '42501');
select test.run(2, test.ap(:'p2', true)) as _ \gset
select test.fails(format($c$insert into public.coffee_lots(code, producer_id, distributor_id, variety, received_at, process_type, received_weight_kg)
  values ('TEST-ARCH', %L, test.id(2), 'ARCH', now(), 'washed', 1)$c$, :'p2'), '55000', null, 'PRODUCTOR_ARCHIVADO');
select test.run(2, test.ap(:'p2', false)) as _ \gset

-- ===== Aislamiento de lectura (S06) y escritura directa cerrada (S13) =====
select test.ok(test.run(2, format('select count(*) from public.producers where id in (%L,%L)', :'p1', :'p2')) = '2', 'F3 D1 ve sus productores');
select test.ok(test.run(2, format('select count(*) from public.producers where id = %L', :'pa')) = '0', 'F3 D1 no ve el productor de D2');
select test.ok(test.run(3, format('select count(*) from public.producers where id in (%L,%L)', :'p1', :'p2')) = '0', 'F3 D2 no ve los de D1');
select test.ok(test.run(3, format('select count(*) from public.coffee_lots where producer_id = %L', :'p1')) = '0', 'F3 D2 no ve los lotes de D1');
select test.ok(test.run(3, format('select count(*) from public.quality_assessments where lot_id = %L', :'l1')) = '0', 'F3 D2 no ve las evaluaciones de D1');
select test.ok(test.run(3, format('select count(*) from public.inventory_movements where lot_id = %L', :'l1')) = '0', 'F3 D2 no ve la entrada de D1');
select test.ok(test.run(2, 'select count(*) from public.producers where distributor_id <> test.id(2)') = '0'
  and test.run(2, 'select count(*) from public.coffee_lots where distributor_id <> test.id(2)') = '0', 'F3 D1 solo ve lo suyo');
select test.ok(test.run(a, 'select count(*) from public.producers') = '0'
  and test.run(a, 'select count(*) from public.coffee_lots') = '0'
  and test.run(a, 'select count(*) from public.quality_assessments') = '0', 'F3 el comprador y el inactivo no ven nada '||a) from unnest(array[4,5,6]) a;
select test.ok(test.run(1, format('select count(*) from public.producers where id in (%L,%L,%L)', :'p1', :'p2', :'pa')) = '3', 'F3 el administrador ve todo');
select test.ok(test.err(2, 'select idempotency_key from public.producers') like '42501:%', 'F3 la clave de reintento no se lee');
select test.ok(test.err(2, 'select idempotency_key from public.quality_assessments') like '42501:%', 'F3 la clave de evaluación no se lee');
select test.ok(test.err(2, format('update public.producers set name = %L where id = %L', 'Directo', :'p1')) like '42501:%', 'F3 sin escritura directa en productores');
select test.ok(test.err(2, format('insert into public.coffee_lots(code) values (%L)', 'X')) like '42501:%', 'F3 sin escritura directa en lotes');
select test.ok(test.err(2, format('delete from public.quality_assessments where id = %L', :'e1')) like '42501:%', 'F3 sin borrado de evaluaciones');
select test.ok(test.err(1, format('update public.quality_assessments set cupping_score = 1 where id = %L', :'e1')) like '42501:%', 'F3 el administrador no edita evaluaciones');

-- ===== Equivalencia entre la RPC pública y la firma delegada (S15, S23) =====
select test.run(2, test.np(gen_random_uuid(), nombre => 'Productor delegado ficticio', sch => 'private')) as pd \gset
select test.ok((select distributor_id = test.id(2) and created_by = test.id(2) from public.producers where id = :'pd'), 'F3 delegada: crear productor');
select test.ok(test.err(2, test.np(gen_random_uuid(), dist => test.id(3), sch => 'private')) = '42501:insufficient_privilege', 'F3 delegada: D1 no crea para D2');
select test.ok(test.err(4, test.np(gen_random_uuid(), sch => 'private')) = '42501:insufficient_privilege', 'F3 delegada: el comprador no crea');
select test.ok(test.err(2, test.np(gen_random_uuid(), nombre => '', sch => 'private')) = '22023:invalid_parameter_value', 'F3 delegada: datos inválidos');
select test.run(2, test.ep(:'pd', nombre => 'Productor delegado editado', sch => 'private')) as _ \gset
select test.ok((select name = 'Productor delegado editado' from public.producers where id = :'pd'), 'F3 delegada: editar');
select test.ok(test.err(3, test.ep(:'pd', sch => 'private')) = '42501:insufficient_privilege', 'F3 delegada: D2 no edita');
select test.run(2, test.ap(:'pd', true, 'private')) as _ \gset
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'pd', sch => 'private')) = '55000:PRODUCTOR_ARCHIVADO', 'F3 delegada: archivado no recibe');
select test.ok(test.err(3, test.ap(:'pd', false, 'private')) = '42501:insufficient_privilege', 'F3 delegada: D2 no restaura');
select test.run(2, test.ap(:'pd', false, 'private')) as _ \gset
select gen_random_uuid() as kd \gset
select test.run(2, test.rl(:'kd', :'pd', variedad => 'DELEGADA', peso => '7.125', sch => 'private')) ::jsonb ->> 'id' as ld \gset
select test.ok((select m.quantity_kg = 7.125 and m.quantity_kg = l.received_weight_kg from public.coffee_lots l
  join public.inventory_movements m on m.lot_id = l.id where l.id = :'ld'), 'F3 delegada: recibir lote');
select test.ok(test.run(2, test.rl(:'kd', :'pd', variedad => 'DELEGADA', peso => '7.125')) ::jsonb ->> 'id' = :'ld',
  'F3 el reintento por la RPC reconoce el lote recibido por la firma delegada');
select test.ok(test.err(3, test.rl(gen_random_uuid(), :'pd', sch => 'private')) = '42501:insufficient_privilege', 'F3 delegada: D2 no recibe');
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'pd', peso => '1.2345', sch => 'private')) = '22023:invalid_parameter_value', 'F3 delegada: peso con exceso de decimales');
select test.run(2, test.ev(gen_random_uuid(), :'ld', hum => '10', sch => 'private')) as _ \gset
select test.ok(test.err(3, test.ev(gen_random_uuid(), :'ld', hum => '10', sch => 'private')) = '42501:insufficient_privilege', 'F3 delegada: D2 no evalúa');
select test.ok(test.err(4, test.ev(gen_random_uuid(), :'ld', hum => '10', sch => 'private')) = '42501:insufficient_privilege', 'F3 delegada: el comprador no evalúa');
-- Los auxiliares no son ejecutables por el cliente.
select test.ok(test.err(2, $c$select private.operator_id()$c$) like '42501:%', 'F3 operator_id no es ejecutable');
select test.ok(test.err(2, $c$select private.parse_decimal('1', 3, 2)$c$) like '42501:%', 'F3 parse_decimal no es ejecutable');
select test.ok(test.err(2, $c$select private.clean_text('x', 3)$c$) like '42501:%', 'F3 clean_text no es ejecutable');
select test.ok(test.err(2, $c$select private.new_lot_code(current_date)$c$) like '42501:%', 'F3 new_lot_code no es ejecutable');
select test.ok(test.err(2, $c$select private.guard_producer()$c$) like '42501:%', 'F3 guard_producer no es ejecutable');
select test.ok(test.err(2, $c$select public.recibir_lote(gen_random_uuid(), gen_random_uuid(), 'V', 'washed', null, now(), '1', null, test.id(3))$c$) like '42883:%', 'F3 sin parámetros de identidad adicionales');

-- ===== Plan genérico (regresión de 0500): las subconsultas de las políticas siempre se planifican =====
set plan_cache_mode = force_generic_plan;
select test.run(2, test.np(gen_random_uuid(), nombre => 'Productor genérico ficticio')) as pg \gset
select test.run(2, test.rl(gen_random_uuid(), :'pg', variedad => 'GENERICO', peso => '3.5')) ::jsonb ->> 'id' as lg \gset
select test.run(2, test.ev(gen_random_uuid(), :'lg', hum => '9.5')) as _ \gset
select test.run(1, test.ev(gen_random_uuid(), :'lg', pts => '82')) as _ \gset
select test.run(1, test.ep(:'pg', nombre => 'Productor genérico ficticio', doc => 'G-1')) as _ \gset
select test.run(1, test.ap(:'pg', true)) as _ \gset
select test.ok(test.err(3, test.rl(gen_random_uuid(), :'pg')) = '42501:insufficient_privilege', 'F3 plan genérico: rechazo ajeno');
select test.ok(test.err(2, test.rl(gen_random_uuid(), :'pg')) = '55000:PRODUCTOR_ARCHIVADO', 'F3 plan genérico: archivado');
select test.run(1, test.np(gen_random_uuid(), dist => test.id(2), nombre => 'Productor genérico del administrador')) as _ \gset
reset plan_cache_mode;
select test.ok((select count(*) = 2 from public.quality_assessments where lot_id = :'lg'), 'F3 plan genérico: evaluaciones');

-- ===== Índices de idempotencia (como propietario, para aislar la restricción de la función) =====
select test.fails(format($c$insert into public.producers(distributor_id, created_by, name, department, province, district, locality, idempotency_key)
  values (test.id(2), test.id(2), 'Duplicado', 'D', 'P', 'T', 'L', %L)$c$, :'kp1'), '23505', 'producer_request');
select test.fails(format($c$insert into public.quality_assessments(lot_id, assessed_by, observations, idempotency_key)
  values (%L, test.id(2), 'Duplicada', %L)$c$, :'l1', :'ke1'), '23505', 'assessment_request');
begin;
-- La misma clave de otro actor, o ninguna clave, sí es válida.
insert into public.producers(distributor_id, created_by, name, department, province, district, locality, idempotency_key)
  values (test.id(3), test.id(3), 'Otra clave ficticia', 'D', 'P', 'T', 'L', :'kp1'),
         (test.id(3), test.id(3), 'Sin clave uno', 'D', 'P', 'T', 'L', null),
         (test.id(3), test.id(3), 'Sin clave dos', 'D', 'P', 'T', 'L', null);
insert into public.quality_assessments(lot_id, assessed_by, observations, idempotency_key)
  values (:'l1', test.id(1), 'Otra clave', :'ke1'), (:'l1', test.id(1), 'Sin clave', null), (:'l1', test.id(1), 'Sin clave', null);
rollback;

-- ===== Auditoría =====
-- Solo las operaciones aceptadas auditan, con metadatos de lista cerrada y sin datos personales.
select test.ok(not exists (select 1 from public.audit_logs where action in ('crear_productor','editar_productor','archivar_productor',
  'recibir_lote','evaluar_lote') and (metadata ?| array['name','document_number','phone','latitude','longitude','weight','notes','reason'])),
  'F3 la auditoría no copia datos personales ni comerciales');
select test.ok((select count(*) = count(distinct entity_id) from public.audit_logs where action in ('recibir_lote','evaluar_lote','crear_productor')),
  'F3 una sola auditoría de alta por entidad');
select test.ok(test.run(1, $c$select count(*) from public.audit_logs where action in ('crear_productor','editar_productor','archivar_productor','recibir_lote','evaluar_lote')$c$)::int > 10
  and test.run(2, 'select count(*) from public.audit_logs') = '0', 'F3 solo el administrador lee la auditoría');
