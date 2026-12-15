-- Fase 4 (F4, S06/S07/S13/S15/S23 para ajustar_inventario, registrar_merma y saldos_inventario, y la defensa
-- del disparador guard_stock). Solo en el clúster desechable; todo ocurre en una transacción que se revierte.
-- Actores: 1 administrador, 2 y 3 distribuidores (2 es dueño de los lotes de prueba), 4 comprador, 7 sin perfil.
-- Reutiliza test.run, test.err y test.world de produccion.sql. Datos ficticios.
begin;

create function test.aj(key uuid, lote uuid, sentido text, cant text, motivo text default 'Ajuste ficticio',
  sch text default 'public') returns text language sql as $$
  select format('select %s.ajustar_inventario(%L,%L,%L,%L,%L)', sch, key, lote, sentido, cant, motivo)
$$;
create function test.mm(key uuid, lote uuid, cant text, motivo text default 'Merma ficticia',
  sch text default 'public') returns text language sql as $$
  select format('select %s.registrar_merma(%L,%L,%L,%L)', sch, key, lote, cant, motivo)
$$;
-- Saldos de un lote leídos como propietario: físico/reservado/disponible/vendido/merma.
create function test.sal(lote uuid) returns text language sql as $$
  select format('%s/%s/%s/%s/%s', fisico, reservado, disponible, vendido, merma) from private.saldos(lote)
$$;
select test.ok(true, 'ayudantes de la fase 4');

-- ===== Datos =====
-- Lote 26: 100 kg físicos y 70 reservados (F4). Lote 27: todas las clases de movimiento (fórmulas).
-- Lote 28: 50 kg, entrada de la administración con clave conocida (límites y reintentos). Lote 29: en el tope.
insert into public.coffee_lots(id,code,producer_id,distributor_id,variety,received_at,process_type,received_weight_kg)
  select test.id(n),'F4-LOTE-'||n,test.id(12),test.id(2),'Prueba',now(),'washed',w
  from (values (26,100),(27,200),(28,50),(29,999999999)) as f(n,w);
select test.mov(260,'entry',26,null,null,100);
select test.mov(270,'entry',27,null,null,200);
insert into public.inventory_movements(id,lot_id,movement_type,quantity_kg,performed_by,idempotency_key)
  values (test.id(280),test.id(28),'entry',50,test.id(1),'22222222-2222-2222-2222-222222222222'),
         (test.id(290),test.id(29),'entry',999999999,test.id(1),gen_random_uuid());
insert into public.orders(id,buyer_id,distributor_id,status,total_amount,idempotency_key)
  select test.id(n),test.id(4),test.id(2),'confirmado',100,gen_random_uuid() from unnest(array[44,45,46,47,48]) n;
insert into public.order_items(order_id,lot_id,distributor_id,quantity_kg,price_per_kg)
  select test.id(o),test.id(l),test.id(2),q,10 from (values (44,26,70),(45,27,30),(46,27,40),(47,27,25),(48,28,1)) as f(o,l,q);
select test.mov(261,'reservation',26,44,null,70);

-- ===== Fórmulas de saldo (5.1) =====
-- 200 + 20 − 5 − 7 = 208 físicos; reserva 30 liberada; reserva 40 despachada; reserva abierta de 25.
select test.mov(271,'adjustment_in',27,null,null,20,false,'Ajuste ficticio');
select test.mov(272,'adjustment_out',27,null,null,5,false,'Ajuste ficticio');
select test.mov(273,'adjustment_out',27,null,null,7,true,'Merma ficticia');
select test.mov(274,'reservation',27,45,null,30);
select test.mov(275,'release',27,45,274,30);
select test.mov(276,'reservation',27,46,null,40);
select test.mov(277,'dispatch',27,46,276,40);
select test.mov(278,'reservation',27,47,null,25);
select test.ok(test.sal(test.id(27)) = '168.000/25.000/143.000/40.000/7.000', 'F4 fórmulas: físico 168, reservado 25, disponible 143, vendido 40, merma 7');
select test.ok(test.sal(test.id(26)) = '100.000/70.000/30.000/0.000/0.000', 'F4 el lote de la prueba parte de 100 físicos y 70 reservados');
select test.ok((select count(*) = 4 from private.saldos() where lote_id in (test.id(26),test.id(27),test.id(28),test.id(29))),
  'F4 un renglón por lote, sin duplicados');
select test.ok((select fisico = 168 and reservado = 25 and disponible = 143 and vendido = 40 and merma = 7
  from public.saldos_inventario(test.id(27))), 'F4 saldos_inventario coincide con private.saldos');

-- ===== F4: ajuste y merma con 100 físicos y 70 reservados =====
select test.world() as w \gset
-- D1 (dueño del lote) intenta ajustar: solo el administrador. También D2 y el comprador.
select test.ok(test.err(2, test.aj(gen_random_uuid(), test.id(26), 'entrada', '5')) = '42501:insufficient_privilege', 'F4 el distribuidor dueño no ajusta');
select test.ok(test.err(3, test.aj(gen_random_uuid(), test.id(26), 'salida', '5')) = '42501:insufficient_privilege', 'F4 otro distribuidor no ajusta');
select test.ok(test.err(2, test.mm(gen_random_uuid(), test.id(26), '5')) = '42501:insufficient_privilege', 'F4 el distribuidor no registra mermas');
select test.ok(test.err(a, test.aj(gen_random_uuid(), test.id(26), 'entrada', '5')) = '42501:insufficient_privilege', 'F4 sin rol operativo '||a)
  from unnest(array[4,7]) a;
select test.ok(test.err(0, test.aj(gen_random_uuid(), test.id(26), 'entrada', '5'), 'anon') like '42501:%', 'F4 anónimo no ajusta');
-- A omite el motivo (nulo, vacío, solo espacios).
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(26), 'entrada', '5', m)) = '22023:invalid_parameter_value', 'F4 sin motivo en el ajuste')
  from (values (null::text), (''), ('   '), (E'\t\n')) v(m);
select test.ok(test.err(1, test.mm(gen_random_uuid(), test.id(26), '5', m)) = '22023:invalid_parameter_value', 'F4 sin motivo en la merma')
  from (values (null::text), (''), ('   ')) v(m);
-- Merma de 31 kg con solo 30 disponibles: lo reservado no se consume. Lo mismo con una salida.
select test.ok(test.err(1, test.mm(gen_random_uuid(), test.id(26), '31')) = '55000:STOCK_INSUFICIENTE', 'F4 merma de 31 kg rechazada');
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(26), 'salida', '31')) = '55000:STOCK_INSUFICIENTE', 'F4 salida de 31 kg rechazada');
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(26), 'salida', '30.001')) = '55000:STOCK_INSUFICIENTE', 'F4 un gramo de más se rechaza');
select test.ok(test.world() = :'w', 'F4 los tres intentos y el resto de rechazos no escriben ni auditan');
-- Merma autorizada de 10 kg: 90 físicos, 70 reservados, 20 disponibles.
select gen_random_uuid() as k1 \gset
select test.run(1, test.mm(:'k1', test.id(26), '10', 'Humedad en bodega ficticia')) as m1 \gset
select test.ok(test.sal(test.id(26)) = '90.000/70.000/20.000/0.000/10.000', 'F4 merma de 10 kg: 90 físicos, 70 reservados y 20 disponibles');
select test.ok((select movement_type = 'adjustment_out' and is_loss and quantity_kg = 10 and performed_by = test.id(1)
  and reason = 'Humedad en bodega ficticia' and lot_id = test.id(26) and order_id is null and reservation_id is null
  from public.inventory_movements where id = :'m1'), 'F4 el movimiento registra tipo, merma, responsable y motivo');
select test.ok((select count(*) = 1 and bool_and(actor_id = test.id(1) and entity_type = 'inventory_movements'
  and metadata = jsonb_build_object('lot_id', test.id(26), 'movement_type', 'adjustment_out', 'is_loss', true))
  from public.audit_logs where entity_id = :'m1' and action = 'registrar_merma'), 'F4 una auditoría de lista cerrada, sin kg ni motivo');
-- Reintento idéntico: mismo movimiento, sin filas ni auditoría nuevas.
select test.world() as w \gset
select test.ok(test.run(1, test.mm(:'k1', test.id(26), '10', 'Humedad en bodega ficticia')) = :'m1', 'F4 el reintento devuelve el mismo movimiento');
select test.ok(test.world() = :'w', 'F4 el reintento no escribe ni audita');
select test.ok((select count(*) = 1 from public.inventory_movements where lot_id = test.id(26) and movement_type = 'adjustment_out')
  and (select count(*) = 1 from public.audit_logs where action = 'registrar_merma' and entity_id = :'m1'),
  'F4 una sola anotación y una sola auditoría pese al reintento');
-- La misma clave con otro contenido (kg, lote, motivo, tipo, merma como ajuste) es un conflicto controlado.
select test.ok(test.err(1, test.mm(:'k1', test.id(26), '11', 'Humedad en bodega ficticia')) = '23505:IDEMPOTENCIA_CONFLICTO', 'F4 clave con otros kg');
select test.ok(test.err(1, test.mm(:'k1', test.id(26), '10', 'Otro motivo')) = '23505:IDEMPOTENCIA_CONFLICTO', 'F4 clave con otro motivo');
select test.ok(test.err(1, test.mm(:'k1', test.id(28), '10', 'Humedad en bodega ficticia')) = '23505:IDEMPOTENCIA_CONFLICTO', 'F4 clave con otro lote');
select test.ok(test.err(1, test.aj(:'k1', test.id(26), 'salida', '10', 'Humedad en bodega ficticia')) = '23505:IDEMPOTENCIA_CONFLICTO',
  'F4 una merma no se reintenta como ajuste de salida');
select test.ok(test.err(1, test.aj(:'k1', test.id(26), 'entrada', '10', 'Humedad en bodega ficticia')) = '23505:IDEMPOTENCIA_CONFLICTO', 'F4 clave con otro sentido');
-- La clave de una entrada de la misma persona tampoco se reutiliza.
select test.ok(test.err(1, test.aj('22222222-2222-2222-2222-222222222222', test.id(28), 'entrada', '50')) = '23505:IDEMPOTENCIA_CONFLICTO',
  'F4 la clave de una entrada no sirve para un ajuste');
select test.ok(test.world() = :'w', 'F4 los conflictos no escriben');
-- Un ajuste de entrada y uno de salida valen lo que dicen y no tocan lo reservado.
select test.run(1, test.aj(gen_random_uuid(), test.id(26), 'entrada', '4.5', 'Conteo ficticio')) is not null as ok_in \gset
select test.ok(test.sal(test.id(26)) = '94.500/70.000/24.500/0.000/10.000', 'F4 ajuste de entrada: sube físico y disponible, no lo reservado');
select test.run(1, test.aj(gen_random_uuid(), test.id(26), 'salida', '24.5', 'Conteo ficticio')) is not null as ok_out \gset
select test.ok(test.sal(test.id(26)) = '70.000/70.000/0.000/0.000/10.000', 'F4 salida hasta agotar lo disponible: reservado intacto');
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(26), 'salida', '0.001')) = '55000:STOCK_INSUFICIENTE', 'F4 sin disponible no sale nada');
select test.ok((select count(*) = 1 from public.inventory_movements where lot_id = test.id(26) and movement_type = 'adjustment_out' and not is_loss
  and quantity_kg = 24.5 and reason = 'Conteo ficticio'), 'F4 la salida no es merma');

-- ===== Cantidades y textos inválidos (cada rechazo exige 22023 y no escribe) =====
select test.world() as w \gset
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(28), 'entrada', q)) = '22023:invalid_parameter_value', 'F4 cantidad inválida «'||coalesce(q, 'nulo')||'»')
  from (values ('0'), ('0.000'), ('-1'), ('+1'), ('1e2'), ('NaN'), ('Infinity'), ('-Infinity'), (''), (null::text), (' 5'), ('5 '),
    ('1,5'), ('1.2345'), ('1.5000'), ('1000000000'), ('.5'), ('5.'), ('٣')) v(q);
select test.ok(test.err(1, test.mm(gen_random_uuid(), test.id(28), q)) = '22023:invalid_parameter_value', 'F4 merma con cantidad inválida «'||coalesce(q, 'nulo')||'»')
  from (values ('0'), ('-1'), ('1e2'), ('NaN'), (''), (null::text), ('1.2345')) v(q);
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(28), s, '1')) = '22023:invalid_parameter_value', 'F4 sentido inválido «'||coalesce(s, 'nulo')||'»')
  from (values ('otro'), (''), (null::text), ('ENTRADA'), ('adjustment_in')) v(s);
select test.ok(test.err(1, test.aj(null, test.id(28), 'entrada', '1')) = '22023:invalid_parameter_value', 'F4 sin clave');
select test.ok(test.err(1, test.aj(gen_random_uuid(), null, 'entrada', '1')) = '22023:invalid_parameter_value', 'F4 sin lote');
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(28), 'entrada', '1', repeat('x', 501))) = '22023:invalid_parameter_value', 'F4 motivo de 501 caracteres');
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(28), 'entrada', '1', 'mal'||chr(1)||'motivo')) = '22023:invalid_parameter_value', 'F4 motivo con carácter de control');
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(28), 'entrada', '1', 'dos'||chr(10)||'líneas')) = '22023:invalid_parameter_value', 'F4 motivo de varias líneas');
select test.ok(test.world() = :'w', 'F4 los datos inválidos no escriben ni auditan');
-- Lote inexistente o ajeno: indistinguibles. El administrador ve todo; los demás, solo lo suyo.
select test.ok(test.err(1, test.aj(gen_random_uuid(), gen_random_uuid(), 'entrada', '1')) = '42501:insufficient_privilege', 'F4 lote inexistente');
select test.ok(test.world() = :'w', 'F4 el lote inexistente no escribe');

-- ===== Límites: 50 kg exactos y tope de 999 999 999.999 =====
select test.run(1, test.aj(gen_random_uuid(), test.id(28), 'salida', '50', 'Vaciado ficticio')) is not null as vaciado \gset
select test.ok(test.sal(test.id(28)) = '0.000/0.000/0.000/0.000/0.000', 'F4 se puede sacar exactamente lo disponible');
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(28), 'salida', '0.001')) = '55000:STOCK_INSUFICIENTE', 'F4 nada más sale de un lote vacío');
select test.ok(test.err(1, test.mm(gen_random_uuid(), test.id(28), '0.001')) = '55000:STOCK_INSUFICIENTE', 'F4 ni como merma');
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(29), 'entrada', '1')) = '55000:STOCK_EXCEDIDO', 'F4 pasar de 999 999 999.999 kg se rechaza');
select test.run(1, test.aj(gen_random_uuid(), test.id(29), 'entrada', '0.999', 'Tope ficticio')) is not null as tope \gset
select test.ok(test.sal(test.id(29)) = '999999999.999/0.000/999999999.999/0.000/0.000', 'F4 el tope exacto se admite');
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(29), 'entrada', '0.001')) = '55000:STOCK_EXCEDIDO', 'F4 un gramo sobre el tope se rechaza');

-- ===== Aislamiento y lectura de saldos (S06/S07) =====
select test.ok(test.run(2, 'select count(*) from public.saldos_inventario() where lote_id in (select test.id(n) from generate_series(26,29) n)') = '4', 'F4 el dueño ve sus cuatro lotes');
select test.ok(test.run(3, 'select count(*) from public.saldos_inventario() where lote_id in (select test.id(n) from generate_series(26,29) n)') = '0', 'F4 otro distribuidor no ve saldos ajenos');
select test.ok(test.run(3, format('select count(*) from public.saldos_inventario(%L)', test.id(26))) = '0', 'F4 ni pidiéndolos por identificador');
select test.ok(test.run(1, 'select count(*) from public.saldos_inventario() where lote_id in (select test.id(n) from generate_series(26,29) n)') = '4', 'F4 la administración ve todo');
select test.ok(test.run(a, 'select count(*) from public.saldos_inventario()') = '0', 'F4 sin rol operativo no hay saldos '||a) from unnest(array[4,5,6,7]) a;
select test.ok(test.err(0, 'select count(*) from public.saldos_inventario()', 'anon') like '42501:%', 'F4 el anónimo no ejecuta saldos_inventario');
select test.ok(test.run(2, format('select disponible::text from public.saldos_inventario(%L)', test.id(27))) = '143.000', 'F4 el dueño lee el disponible por RPC');
select test.ok(test.run(2, 'select count(*) from public.saldos_inventario() where lote_id = ' || quote_literal(test.id(23))) = '0', 'F4 el distribuidor no ve el lote de otro');

-- ===== Escritura directa sigue cerrada (S13) =====
select test.ok(test.err(1, format($c$insert into public.inventory_movements(lot_id,movement_type,quantity_kg,performed_by,is_loss,reason,idempotency_key)
  values (%L,'adjustment_in',1,%L,false,'Directo',gen_random_uuid())$c$, test.id(28), test.id(1))) like '42501:%', 'F4 el administrador no inserta movimientos directamente');
select test.ok(test.err(1, format('update public.coffee_lots set updated_at = now() where id = %L', test.id(28))) like '42501:%', 'F4 ni toca coffee_lots');
select test.ok(test.err(1, format('delete from public.inventory_movements where lot_id = %L', test.id(28))) like '42501:%', 'F4 ni borra movimientos');
-- ct_ops, con una sesión sin identidad verificada, tampoco escribe aunque ahora tenga columnas de ajuste.
select test.claims(1, 102);
set role ct_ops;
select test.fails(format($c$insert into public.inventory_movements(lot_id,movement_type,quantity_kg,performed_by,is_loss,reason,idempotency_key)
  values (%L,'adjustment_in',1,%L,false,'Sin identidad',gen_random_uuid())$c$, test.id(28), test.id(1)), '42501');
reset role;

-- ===== Equivalencia entre la RPC pública y la firma delegada (S15, S23) =====
select test.ok(test.err(2, test.aj(gen_random_uuid(), test.id(28), 'entrada', '1', sch => 'private')) = '42501:insufficient_privilege', 'F4 la firma delegada también rechaza al distribuidor');
select test.ok(test.err(4, test.mm(gen_random_uuid(), test.id(28), '1', sch => 'private')) = '42501:insufficient_privilege', 'F4 y al comprador');
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(28), 'salida', '1', sch => 'private')) = '55000:STOCK_INSUFICIENTE', 'F4 la firma delegada valida los saldos igual');
select test.run(1, test.aj(gen_random_uuid(), test.id(28), 'entrada', '2', 'Delegada ficticia', sch => 'private')) is not null as delegada \gset
select test.ok(test.sal(test.id(28)) = '2.000/0.000/2.000/0.000/0.000', 'F4 la firma delegada produce el mismo efecto autorizado');
select test.ok(test.err(1, 'select private.aplicar_ajuste(gen_random_uuid(), ' || quote_literal(test.id(28)) || ', ''adjustment_in'', false, ''1'', ''x'', ''x'')') like '42501:%',
  'F4 el auxiliar no es ejecutable por authenticated');
select test.ok(test.err(1, 'select private.guard_stock()') like '42501:%', 'F4 el disparador no es ejecutable por authenticated');

-- ===== Atomicidad: si la auditoría falla no queda movimiento =====
create function test.f4_boom() returns trigger language plpgsql as $$
begin raise exception using errcode = 'P0001', message = 'fallo simulado'; end $$;
create trigger f4_boom before insert on public.audit_logs for each row
  when (new.action in ('ajustar_inventario', 'registrar_merma')) execute function test.f4_boom();
select test.world() as w \gset
select test.ok(test.err(1, test.aj(gen_random_uuid(), test.id(28), 'entrada', '1')) = 'P0001:fallo simulado', 'F4 la falla de auditoría se propaga (ajuste)');
select test.ok(test.err(1, test.mm(gen_random_uuid(), test.id(28), '1')) = 'P0001:fallo simulado', 'F4 la falla de auditoría se propaga (merma)');
select test.ok(test.world() = :'w' and test.sal(test.id(28)) = '2.000/0.000/2.000/0.000/0.000', 'F4 sin auditoría no queda movimiento');
drop trigger f4_boom on public.audit_logs;

-- ===== Plan genérico: el mismo resultado que con planes personalizados =====
select set_config('plan_cache_mode', 'force_generic_plan', false);
select test.run(1, test.aj(gen_random_uuid(), test.id(28), 'entrada', '1', 'Plan genérico ficticio')) is not null as genericoa \gset
select test.ok(test.err(1, test.mm(gen_random_uuid(), test.id(28), '99')) = '55000:STOCK_INSUFICIENTE', 'F4 plan genérico: rechazo de stock');
select test.ok(test.err(2, test.aj(gen_random_uuid(), test.id(28), 'entrada', '1')) = '42501:insufficient_privilege', 'F4 plan genérico: rechazo de rol');
select test.ok(test.run(2, format('select disponible::text from public.saldos_inventario(%L)', test.id(28))) = '3.000', 'F4 plan genérico: saldos');
reset plan_cache_mode;

-- ===== Defensa del disparador guard_stock con inserciones directas (como propietario del clúster) =====
select test.world() as w \gset
select test.sal(test.id(26)) as base26 \gset
select test.ok(:'base26' = '70.000/70.000/0.000/0.000/10.000', 'F4 base del disparador');
-- Con 70 físicos y 70 reservados, cualquier salida directa dejaría reservado > físico.
select test.fails(format($c$insert into public.inventory_movements(lot_id,movement_type,quantity_kg,performed_by,reason,idempotency_key)
  values (%L,'adjustment_out',0.001,%L,'Directo',gen_random_uuid())$c$, test.id(26), test.id(1)), '55000', null, 'STOCK_INCOHERENTE');
-- Lote 28 con 3 kg: se vacía y ya no admite salidas directas (físico negativo) ni reservas (reservado > físico).
select test.run(1, test.aj(gen_random_uuid(), test.id(28), 'salida', '3', 'Vaciado ficticio')) is not null as vaciado2 \gset
select test.ok(test.sal(test.id(28)) = '0.000/0.000/0.000/0.000/0.000', 'F4 el lote 28 queda vacío');
select test.fails(format($c$insert into public.inventory_movements(lot_id,movement_type,quantity_kg,performed_by,reason,idempotency_key)
  values (%L,'adjustment_out',1,%L,'Directo',gen_random_uuid())$c$, test.id(28), test.id(1)), '55000', null, 'STOCK_INCOHERENTE');
select test.fails($c$select test.mov(281,'reservation',28,48,null,1)$c$, '55000', null, 'STOCK_INCOHERENTE');
-- Por encima del tope.
select test.fails(format($c$insert into public.inventory_movements(lot_id,movement_type,quantity_kg,performed_by,reason,idempotency_key)
  values (%L,'adjustment_in',0.001,%L,'Directo',gen_random_uuid())$c$, test.id(29), test.id(1)), '55000', null, 'STOCK_INCOHERENTE');
-- Una salida directa válida (hay 20 de margen en el lote 27 salvo lo reservado) pasa: control positivo.
select test.mov(282,'adjustment_out',27,null,null,143,false,'Directo ficticio');
select test.ok(test.sal(test.id(27)) = '25.000/25.000/0.000/40.000/7.000', 'F4 control positivo del disparador: vacía lo disponible');
select test.fails($c$select test.mov(283,'adjustment_out',27,null,null,0.001,false,'Directo ficticio')$c$, '55000', null, 'STOCK_INCOHERENTE');
-- Un despacho consume físico y reservado a la vez y deja el saldo coherente: control positivo.
select test.mov(284,'dispatch',27,47,278,25);
select test.ok(test.sal(test.id(27)) = '0.000/0.000/0.000/65.000/7.000', 'F4 el despacho baja físico y reservado juntos');
select test.ok(test.sal(test.id(26)) = :'base26', 'F4 los rechazos del disparador no cambian el saldo');

-- Reservado negativo. Con el esquema íntegro es inalcanzable: la clave foránea (reservation_id, order_id, lot_id,
-- quantity_kg) obliga a cerrar una reserva por su misma cantidad y one_closure impide cerrarla dos veces. Es
-- defensa en profundidad: aquí se retiran esas dos capas (DDL transaccional, se revierte con el ROLLBACK) y el
-- disparador debe seguir rechazando un segundo cierre de la reserva 278, ya despachada, que dejaría -25 reservados.
select test.fails($c$select test.mov(285,'release',27,47,278,25)$c$, '23505', 'one_closure', null);
drop index public.one_closure;
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.inventory_movements'::regclass and contype = 'f'
             and confrelid = 'public.inventory_movements'::regclass loop
    execute format('alter table public.inventory_movements drop constraint %I', c);
  end loop;
end $$;
select test.fails($c$select test.mov(285,'release',27,47,278,25)$c$, '55000', null, 'STOCK_INCOHERENTE');
select test.ok(test.sal(test.id(27)) = '0.000/0.000/0.000/65.000/7.000', 'F4 el rechazo por reservado negativo no cambia el saldo');

rollback;
select test.ok(not exists(select from public.coffee_lots where id in (select test.id(n) from generate_series(26,29) n))
  and not exists(select from pg_proc where proname in ('aj','mm','sal','f4_boom') and pronamespace = 'test'::regnamespace),
  'F4 la suite no deja residuos');
