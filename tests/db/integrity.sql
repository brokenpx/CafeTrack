-- S10, S17, S20 (parte de restricciones), S21b y pre-verificación del disparador de pagos.
-- Solo en el clúster desechable de run.mjs. Cada bloque abre una transacción y la revierte:
-- no deja datos. Las restricciones se ejercen como propietario del clúster para aislarlas de RLS
-- y de las RPC; cada rechazo exige su SQLSTATE y su restricción (test.fails).
-- Datos: lotes 22 (D2) y 23 (D3); pedidos 41 y 42 (D2, lote 22) y 43 (D3, lote 23); reservas 51, 52, 53;
-- entradas 32 y 33; pagos «registro» 61, 62 y 63 (uno por pedido).
select test.claims(1);

-- Los fixtures cumplen las restricciones que se van a ejercer (control previo).
select test.ok((select count(*)=3 from public.inventory_movements where movement_type='reservation')
  and (select count(*)=2 from public.inventory_movements where movement_type='entry')
  and (select count(*)=3 from public.payments), 'datos base de integridad');

-- S10. Referencias cruzadas entre distribuidores y pedidos.
begin;
insert into public.coffee_lots(id,code,producer_id,distributor_id,variety,received_at,process_type,received_weight_kg)
  values (test.id(24),'CTRL-24',test.id(12),test.id(2),'Prueba',now(),'natural',50);  -- control positivo
-- Fase 4: guard_stock exige que toda reserva tenga físico detrás; el lote nuevo recibe su entrada.
select test.mov(58,'entry',24,null,null,50);
select test.fails($c$insert into public.coffee_lots(id,code,producer_id,distributor_id,variety,received_at,process_type,received_weight_kg)
  values (test.id(25),'CTRL-25',test.id(13),test.id(2),'Prueba',now(),'natural',50)$c$,
  '23503','^coffee_lots_producer_id_distributor_id_fkey$');
-- Línea: el pedido es de D2. Con el lote de D3 no hay distribuidor que satisfaga las dos claves.
insert into public.order_items(order_id,lot_id,distributor_id,quantity_kg,price_per_kg)
  values (test.id(41),test.id(24),test.id(2),5,10);  -- control positivo
select test.fails($c$insert into public.order_items(order_id,lot_id,distributor_id,quantity_kg,price_per_kg)
  values (test.id(41),test.id(23),test.id(2),5,10)$c$, '23503','^order_items_lot_id_distributor_id_fkey$');
select test.fails($c$insert into public.order_items(order_id,lot_id,distributor_id,quantity_kg,price_per_kg)
  values (test.id(41),test.id(23),test.id(3),5,10)$c$, '23503','^order_items_order_id_distributor_id_fkey$');
-- Movimientos comerciales: la línea debe existir con el mismo pedido, lote y cantidad.
select test.fails($c$select test.mov(71,'reservation',23,41,null,10)$c$,
  '23503','^inventory_movements_order_id_lot_id_quantity_kg_fkey$');
select test.fails($c$select test.mov(72,'reservation',22,43,null,10)$c$,
  '23503','^inventory_movements_order_id_lot_id_quantity_kg_fkey$');
select test.fails($c$select test.mov(73,'reservation',24,41,null,4)$c$,
  '23503','^inventory_movements_order_id_lot_id_quantity_kg_fkey$');
select test.mov(70,'reservation',24,41,null,5);  -- control positivo (línea creada arriba)
rollback;

-- S10. Hijo de pago con original de otro pedido. El disparador se desactiva solo en esta transacción
-- para que la FK compuesta sea la causa del rechazo.
begin;
alter table public.payments disable trigger payment_integrity;
select test.pay(80,41,'confirmacion',61,100);  -- control positivo
select test.fails($c$select test.pay(81,42,'devolucion_parcial',61,10)$c$,
  '23503','^payments_order_id_original_payment_id_fkey$');
rollback;
-- Con el disparador activo la misma referencia cruzada también se rechaza, por otra causa.
begin;
select test.fails($c$select test.pay(82,42,'devolucion_parcial',61,10)$c$, '23514');
rollback;

-- S17 y S20 (restricciones). Reserva 51: pedido 41, lote 22, 10 kg.
begin;
select test.mov(60,'release',22,41,51,10);  -- control positivo: cierre exacto
select test.fails($c$select test.mov(61,'dispatch',22,41,51,10)$c$, '23505','^one_closure$');  -- segundo cierre, otra clave
rollback;
begin;
select test.mov(60,'dispatch',22,41,51,10);  -- control positivo con despacho
select test.fails($c$select test.mov(61,'release',22,41,51,10)$c$, '23505','^one_closure$');
rollback;
begin;
select test.fails($c$select test.mov(62,'release',22,41,null,10)$c$, '23514','^inventory_movements_check1$');  -- sin reserva
select test.fails($c$select test.mov(63,'dispatch',22,41,63,10)$c$, '23514','^inventory_movements_check2$');   -- se cierra a sí mismo
select test.fails($c$select test.mov(64,'entry',22,41,null,100)$c$, '23514','^inventory_movements_check$');    -- entrada con pedido
select test.fails($c$select test.mov(65,'reservation',22,null,null,10)$c$, '23514','^inventory_movements_check$'); -- reserva sin pedido
select test.fails($c$select test.mov(66,'adjustment_in',22,null,null,5,true,'Motivo ficticio')$c$,
  '23514','^inventory_movements_check3$');  -- pérdida fuera de adjustment_out
select test.fails($c$select test.mov(67,'adjustment_out',22,null,null,5,false,null)$c$,
  '23514','^inventory_movements_check4$');  -- ajuste sin motivo
select test.fails($c$select test.mov(68,'adjustment_in',22,null,null,5,false,'   ')$c$,
  '23514','^inventory_movements_check4$');  -- motivo en blanco
select test.mov(69,'adjustment_out',22,null,null,5,true,'Merma ficticia');  -- controles positivos
select test.mov(59,'adjustment_in',22,null,null,5,false,'Ajuste ficticio');
rollback;
-- Cierre apuntando a algo que no es una reserva abierta de esa línea: la FK compuesta lo rechaza.
begin;
select test.fails($c$select test.mov(60,'release',22,41,32,10)$c$,
  '23503','^inventory_movements_reservation_id_order_id_lot_id_quantit_fkey$');   -- entrada del lote
select test.fails($c$select test.mov(61,'release',23,43,51,10)$c$,
  '23503','^inventory_movements_reservation_id_order_id_lot_id_quantit_fkey$');   -- reserva de otro lote y pedido
select test.fails($c$select test.mov(62,'release',22,41,52,10)$c$,
  '23503','^inventory_movements_reservation_id_order_id_lot_id_quantit_fkey$');   -- reserva de otro pedido, mismo lote
select test.fails($c$select test.mov(63,'release',22,41,51,9)$c$,
  '23503','^inventory_movements_(order_id_lot_id_quantity_kg|reservation_id_order_id_lot_id_quantit)_fkey$'); -- kg distintos
select test.fails($c$select test.mov(64,'release',22,41,null,10)$c$, '23514');   -- sin referencia
rollback;
-- Una segunda reserva de la misma línea y una segunda entrada del lote fallan aun con otra clave de reintento.
begin;
select test.fails($c$select test.mov(60,'reservation',22,41,null,10)$c$, '23505','^one_reservation$');
select test.fails($c$select test.mov(61,'entry',22,null,null,100)$c$, '23505','^one_entry$');
rollback;
-- La clave de reintento de operaciones individuales identifica al actor y la solicitud.
begin;
insert into public.inventory_movements(id,lot_id,movement_type,quantity_kg,performed_by,reason,idempotency_key)
  values (test.id(60),test.id(22),'adjustment_in',5,test.id(1),'Ajuste ficticio','11111111-1111-1111-1111-111111111111');
select test.fails($c$insert into public.inventory_movements(id,lot_id,movement_type,quantity_kg,performed_by,reason,idempotency_key)
  values (test.id(61),test.id(22),'adjustment_in',5,test.id(1),'Ajuste ficticio','11111111-1111-1111-1111-111111111111')$c$,
  '23505','^movement_request$');
rollback;
-- La clave generada nunca es escribible: nadie puede simular una reserva en una entrada.
begin;
select test.fails($c$insert into public.inventory_movements(id,lot_id,movement_type,quantity_kg,performed_by,idempotency_key,reservation_key)
  values (test.id(60),test.id(22),'adjustment_in',5,test.id(1),gen_random_uuid(),test.id(60))$c$, '428C9');
rollback;

-- S21b. Índices de decisión única y de devolución final, aislados del disparador dentro de la transacción.
begin;
alter table public.payments disable trigger payment_integrity;
select test.pay(70,41,'confirmacion',61,100);
select test.fails($c$select test.pay(71,41,'confirmacion',61,100)$c$, '23505','^one_decision$');
rollback;
begin;
alter table public.payments disable trigger payment_integrity;
select test.pay(70,41,'anulacion',61,100);
select test.fails($c$select test.pay(71,41,'anulacion',61,100)$c$, '23505','^one_decision$');
rollback;
begin;
alter table public.payments disable trigger payment_integrity;
select test.pay(70,41,'confirmacion',61,100);
select test.fails($c$select test.pay(71,41,'anulacion',61,100)$c$, '23505','^one_decision$');
rollback;
begin;
alter table public.payments disable trigger payment_integrity;
select test.pay(70,41,'anulacion',61,100);
select test.fails($c$select test.pay(71,41,'confirmacion',61,100)$c$, '23505','^one_decision$');
rollback;
begin;
alter table public.payments disable trigger payment_integrity;
select test.pay(70,41,'confirmacion',61,100);
select test.pay(71,41,'devolucion_parcial',61,20);   -- varias parciales del mismo original sí
select test.pay(72,41,'devolucion_parcial',61,30);
select test.pay(73,41,'devolucion_total',61,50);
select test.fails($c$select test.pay(74,41,'devolucion_total',61,50)$c$, '23505','^one_final_refund$');
select test.pay(75,42,'confirmacion',62,100);        -- decisiones de originales distintos sí
rollback;
-- Con el disparador activo, el mismo segundo evento se rechaza antes de llegar al índice.
begin;
select test.pay(70,41,'confirmacion',61,100);
select test.fails($c$select test.pay(71,41,'confirmacion',61,100)$c$, '23514');
rollback;

-- Disparador payment_integrity como ct_ops (rol real de las operaciones). Pre-verificación: no cierra S19/S21/S21a.
-- ct_ops aún no recibe permisos sobre pagos ni pedidos (módulo 6). Se conceden solo dentro de la
-- transacción y se revierten: la lista blanca de access.sql sigue siendo la fuente de verdad.
begin;
grant select on public.payments to ct_ops;
grant insert on public.payments to ct_ops;
grant select(total_amount, status) on public.orders to ct_ops;
grant update(status) on public.orders to ct_ops;
update public.orders set status='pendiente' where id=test.id(43);
update public.orders set status='cancelado' where id=test.id(42);
select test.claims(1);
set local role ct_ops;
select test.pay(90,41,'registro',null,100);
select test.pay(91,41,'confirmacion',90,100);
select test.fails($c$select test.pay(92,41,'anulacion',90,100)$c$, '23514', null, 'PAGO_YA_CONFIRMADO');
select test.fails($c$select test.pay(92,41,'confirmacion',90,100)$c$, '23514');                        -- segunda confirmación
select test.fails($c$select test.pay(92,41,'devolucion_parcial',90,0)$c$, '23514','^payments_amount_check$');
select test.fails($c$select test.pay(92,41,'devolucion_parcial',90,100)$c$, '23514');                  -- debía ser total
select test.fails($c$select test.pay(92,41,'devolucion_total',90,80)$c$, '23514');                     -- remanente 100
select test.fails($c$select test.pay(92,41,'devolucion_parcial',90,101)$c$, '23514');
select test.pay(93,41,'devolucion_parcial',90,30);
select test.fails($c$select test.pay(94,41,'anulacion',90,100)$c$, '23514', null, 'PAGO_CON_DEVOLUCIONES');
select test.fails($c$select test.pay(94,41,'devolucion_parcial',90,70)$c$, '23514');                   -- 30+70 = total
select test.fails($c$select test.pay(94,41,'devolucion_total',90,40)$c$, '23514');                     -- 30+40 < 100
select test.fails($c$select test.pay(94,41,'devolucion_parcial',90,80)$c$, '23514');                   -- 30+80 > 100
select test.pay(95,41,'devolucion_total',90,70);                                                      -- cierre exacto
select test.fails($c$select test.pay(96,41,'devolucion_parcial',90,1)$c$, '23514');                    -- original agotado
-- Importes y métodos incoherentes y exceso del total del pedido (100).
select test.pay(97,41,'registro',null,60);
select test.pay(98,41,'registro',null,60,'transferencia');
select test.fails($c$select test.pay(99,41,'confirmacion',97,50)$c$, '23514');                         -- importe distinto del original
select test.fails($c$select test.pay(99,41,'confirmacion',97,60,'transferencia')$c$, '23514');        -- método distinto del original
select test.pay(99,41,'confirmacion',97,60);                                                          -- neto 60
select test.fails($c$select test.pay(100,41,'confirmacion',98,60,'transferencia')$c$, '23514');       -- 60+60 > 100
select test.pay(101,41,'anulacion',98,60,'transferencia');                                            -- pendiente: sí se anula
select test.fails($c$select test.pay(102,41,'confirmacion',98,60,'transferencia')$c$, '23514');       -- anulado
-- Pedido ajeno, pendiente o cancelado, actor distinto del registrador y sin rol permitido.
select test.fails($c$select test.pay(103,43,'registro',null,100)$c$, '42501', null, 'insufficient_privilege');
select test.fails($c$select test.pay(104,42,'registro',null,100)$c$, '42501', null, 'insufficient_privilege');
select test.fails($c$select test.pay(105,41,'registro',null,100,'efectivo',9)$c$, '42501', null, 'insufficient_privilege');
reset role;
select test.claims(3);
set local role ct_ops;
select test.fails($c$select test.pay(106,41,'registro',null,100,'efectivo',3)$c$, '42501', null, 'insufficient_privilege');  -- vendedor de otro pedido
reset role;
select test.claims(4);
set local role ct_ops;
select test.fails($c$select test.pay(107,41,'registro',null,100,'efectivo',4)$c$, '42501', null, 'insufficient_privilege');  -- comprador
reset role;
select test.claims(7);
set local role ct_ops;
select test.fails($c$select test.pay(108,41,'registro',null,100,'efectivo',7)$c$, '42501', null, 'insufficient_privilege');  -- sin perfil
reset role;
-- Solo fila de pago propia por clave de reintento: un reintento duplicado se rechaza por unicidad.
select test.claims(1);
set local role ct_ops;
insert into public.payments(id,order_id,event_type,amount,method,recorded_by,idempotency_key)
  values (test.id(110),test.id(41),'registro',10,'otro',test.id(1),'22222222-2222-2222-2222-222222222222');
select test.fails($c$insert into public.payments(id,order_id,event_type,amount,method,recorded_by,idempotency_key)
  values (test.id(111),test.id(41),'registro',10,'otro',test.id(1),'22222222-2222-2222-2222-222222222222')$c$,
  '23505','^payments_order_id_idempotency_key_key$');
reset role;
rollback;
-- Aislamiento distinto de READ COMMITTED: el disparador exige el protocolo previsto.
begin isolation level repeatable read;
grant select on public.payments to ct_ops;
grant insert on public.payments to ct_ops;
grant select(total_amount, status) on public.orders to ct_ops;
grant update(status) on public.orders to ct_ops;
select test.claims(1);
set local role ct_ops;
select test.fails($c$select test.pay(120,41,'registro',null,100)$c$, '42501', null, 'insufficient_privilege');
reset role;
rollback;
-- Tras revertir, los permisos temporales no persisten y los fixtures siguen intactos.
select test.ok(not has_table_privilege('ct_ops','public.payments','INSERT')
  and not has_table_privilege('ct_ops','public.payments','SELECT')
  and not has_column_privilege('ct_ops','public.orders','status','UPDATE'), 'permisos temporales revertidos');
select test.ok((select count(*)=3 from public.payments) and (select count(*)=3 from public.inventory_movements
  where movement_type='reservation') and (select bool_and(status='confirmado') from public.orders), 'sin residuos');

-- Operaciones de módulos futuros (fases 5 y 6): no publicadas. Las de la fase 3 (productores, recepción de
-- lotes y evaluaciones) se publican en la migración 0600 (produccion.sql) y las de la fase 4 (ajuste, merma
-- y saldos) en la 0700 (inventario.sql).
select test.ok(not exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','private') and p.proname in ('actualizar_oferta','archivar_lote',
    'crear_pedido','confirmar_pedido','iniciar_despacho',
    'entregar_pedido','cancelar_pedido','registrar_pago','confirmar_pago','anular_pago','devolver_pago')),
  'sin operaciones de módulos futuros');
-- Sin identidad de sesión, ct_ops no crea lotes ni entradas aunque ahora tenga privilegios por columna.
select test.claims(1,102);  -- sesión que no corresponde al usuario: sin identidad verificada
set role ct_ops;
select test.denied($c$insert into public.inventory_movements(lot_id,movement_type,quantity_kg,performed_by,idempotency_key)
  values (test.id(22),'entry',100,test.id(1),gen_random_uuid())$c$);
select test.denied($c$insert into public.coffee_lots(code,producer_id,distributor_id,variety,received_at,process_type,received_weight_kg)
  values ('X-1',test.id(12),test.id(2),'Prueba',now(),'washed',10)$c$);
select test.denied($c$insert into public.payments(order_id,event_type,amount,method,recorded_by,idempotency_key)
  values (test.id(41),'registro',1,'otro',test.id(1),gen_random_uuid())$c$);
select test.denied($c$insert into public.orders(buyer_id,distributor_id,total_amount,idempotency_key)
  values (test.id(4),test.id(2),1,gen_random_uuid())$c$);
reset role;
