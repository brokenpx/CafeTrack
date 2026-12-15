-- S01, S13 a S16. Verificar privilegios efectivos, no solo nombres de políticas.
select test.ok(count(*)=10 and bool_and(relrowsecurity and relforcerowsecurity), 'RLS')
  from pg_class where relnamespace='public'::regnamespace and relkind='r';
select test.ok(count(*)=2 and bool_and(not rolcanlogin and not rolinherit and not rolbypassrls
  and not rolsuper and not rolcreaterole and not rolcreatedb), 'roles técnicos')
  from pg_roles where rolname in ('ct_ops','ct_identity');
select test.ok(not exists(select from pg_policies where schemaname='public' and cmd <> 'SELECT'
  and roles <> '{ct_ops}'::name[]),'escrituras solo ct_ops');
select test.ok(not has_schema_privilege(r,'auth','usage') and not has_schema_privilege(r,'private','create')
  and not has_schema_privilege(r,'public','create'), 'sin privilegios extra')
  from unnest(array['ct_identity','ct_ops']) r;
select test.ok(not pg_has_role(r,'ct_ops','member') and not pg_has_role(r,'ct_identity','member')
  and not has_schema_privilege(r,'public','create') and not has_schema_privilege(r,'private','create'),'membresías')
  from unnest(array['anon','authenticated','authenticator']) r;
select test.ok(not has_table_privilege(r,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
  and not has_any_column_privilege(r,c.oid,'INSERT,UPDATE,REFERENCES'),'privilegios sobre '||relname)
  from pg_class c cross join unnest(array['anon','authenticated']) r
  where relnamespace='public'::regnamespace and relkind='r';
select test.ok(count(*) filter(where n.nspname='public')=12 and
  count(*) filter(where has_function_privilege('authenticated',p.oid,'execute'))=25 and
  bool_and(not has_function_privilege('anon',p.oid,'execute') and
    (not p.prosecdef or (n.nspname='private' and 'search_path=""'=any(p.proconfig))) and
    (n.nspname<>'public' or (not p.prosecdef and p.proname in
     ('registrar_perfil','editar_contacto','asignar_rol','cambiar_actividad',
      'crear_productor','editar_productor','archivar_productor','recibir_lote','evaluar_lote',
      'ajustar_inventario','registrar_merma','saldos_inventario')))), 'firmas')
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private');
select test.ok(not has_function_privilege('authenticated',p.oid,'execute')
  and pg_get_userbyid(p.proowner)='postgres' and p.prosecdef, 'propietario del auxiliar')
  from pg_proc p where p.oid='private.session_actor_id()'::regprocedure;
-- Lista blanca exacta de privilegios de los roles técnicos. Cualquier ampliación hace fallar la prueba.
select test.ok(not has_table_privilege(r,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
  and has_table_privilege(r,c.oid,'SELECT') = (r='ct_ops' and c.relname='profiles'), 'tabla '||c.relname||' '||r)
  from pg_class c cross join unnest(array['ct_ops','ct_identity']) r
  where c.relnamespace='public'::regnamespace and c.relkind='r';
with actual as (
  select r||' '||p||':'||c.relname||'.'||a.attname k
  from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
  cross join unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) p
  cross join unnest(array['ct_ops','ct_identity']) r
  where c.relnamespace='public'::regnamespace and c.relkind='r'
    and has_column_privilege(r,c.oid,a.attnum,p)
    and not (r='ct_ops' and p='SELECT' and c.relname='profiles')
), expected(k) as (values
  ('ct_identity SELECT:profiles.id'),('ct_identity SELECT:profiles.role'),('ct_identity SELECT:profiles.is_active'),
  ('ct_ops SELECT:producers.distributor_id'),('ct_ops SELECT:coffee_lots.distributor_id'),
  ('ct_ops SELECT:coffee_lots.producer_id'),('ct_ops SELECT:orders.id'),('ct_ops SELECT:orders.buyer_id'),
  ('ct_ops SELECT:orders.distributor_id'),('ct_ops SELECT:order_items.order_id'),('ct_ops SELECT:order_items.lot_id'),
  ('ct_ops INSERT:profiles.id'),('ct_ops INSERT:profiles.full_name'),('ct_ops INSERT:profiles.email'),
  ('ct_ops INSERT:profiles.role'),('ct_ops UPDATE:profiles.full_name'),('ct_ops UPDATE:profiles.phone'),
  ('ct_ops UPDATE:profiles.role'),('ct_ops UPDATE:profiles.is_active'),
  ('ct_ops INSERT:audit_logs.actor_id'),('ct_ops INSERT:audit_logs.action'),('ct_ops INSERT:audit_logs.entity_type'),
  ('ct_ops INSERT:audit_logs.entity_id'),('ct_ops INSERT:audit_logs.metadata'),
  -- Fase 3 (migración 0600). Sin coffee_lots UPDATE ni columnas de reserva, ajuste o pedido en movimientos.
  ('ct_ops SELECT:producers.id'),('ct_ops SELECT:producers.created_by'),('ct_ops SELECT:producers.name'),
  ('ct_ops SELECT:producers.document_number'),('ct_ops SELECT:producers.phone'),('ct_ops SELECT:producers.department'),
  ('ct_ops SELECT:producers.province'),('ct_ops SELECT:producers.district'),('ct_ops SELECT:producers.locality'),
  ('ct_ops SELECT:producers.farm_name'),('ct_ops SELECT:producers.latitude'),('ct_ops SELECT:producers.longitude'),
  ('ct_ops SELECT:producers.archived_at'),('ct_ops SELECT:producers.idempotency_key'),
  ('ct_ops INSERT:producers.distributor_id'),('ct_ops INSERT:producers.created_by'),('ct_ops INSERT:producers.name'),
  ('ct_ops INSERT:producers.document_number'),('ct_ops INSERT:producers.phone'),('ct_ops INSERT:producers.department'),
  ('ct_ops INSERT:producers.province'),('ct_ops INSERT:producers.district'),('ct_ops INSERT:producers.locality'),
  ('ct_ops INSERT:producers.farm_name'),('ct_ops INSERT:producers.latitude'),('ct_ops INSERT:producers.longitude'),
  ('ct_ops INSERT:producers.idempotency_key'),
  ('ct_ops UPDATE:producers.name'),('ct_ops UPDATE:producers.document_number'),('ct_ops UPDATE:producers.phone'),
  ('ct_ops UPDATE:producers.department'),('ct_ops UPDATE:producers.province'),('ct_ops UPDATE:producers.district'),
  ('ct_ops UPDATE:producers.locality'),('ct_ops UPDATE:producers.farm_name'),('ct_ops UPDATE:producers.latitude'),
  ('ct_ops UPDATE:producers.longitude'),('ct_ops UPDATE:producers.archived_at'),
  ('ct_ops SELECT:coffee_lots.id'),('ct_ops SELECT:coffee_lots.code'),('ct_ops SELECT:coffee_lots.variety'),
  ('ct_ops SELECT:coffee_lots.harvest_date'),('ct_ops SELECT:coffee_lots.received_at'),
  ('ct_ops SELECT:coffee_lots.process_type'),('ct_ops SELECT:coffee_lots.received_weight_kg'),
  ('ct_ops SELECT:coffee_lots.notes'),
  ('ct_ops INSERT:coffee_lots.code'),('ct_ops INSERT:coffee_lots.producer_id'),('ct_ops INSERT:coffee_lots.distributor_id'),
  ('ct_ops INSERT:coffee_lots.variety'),('ct_ops INSERT:coffee_lots.harvest_date'),('ct_ops INSERT:coffee_lots.received_at'),
  ('ct_ops INSERT:coffee_lots.process_type'),('ct_ops INSERT:coffee_lots.received_weight_kg'),('ct_ops INSERT:coffee_lots.notes'),
  ('ct_ops SELECT:quality_assessments.id'),('ct_ops SELECT:quality_assessments.lot_id'),
  ('ct_ops SELECT:quality_assessments.assessed_by'),('ct_ops SELECT:quality_assessments.assessed_at'),
  ('ct_ops SELECT:quality_assessments.moisture_percent'),('ct_ops SELECT:quality_assessments.defect_percent'),
  ('ct_ops SELECT:quality_assessments.cupping_score'),('ct_ops SELECT:quality_assessments.classification'),
  ('ct_ops SELECT:quality_assessments.observations'),('ct_ops SELECT:quality_assessments.idempotency_key'),
  ('ct_ops INSERT:quality_assessments.lot_id'),('ct_ops INSERT:quality_assessments.assessed_by'),
  ('ct_ops INSERT:quality_assessments.moisture_percent'),('ct_ops INSERT:quality_assessments.defect_percent'),
  ('ct_ops INSERT:quality_assessments.cupping_score'),('ct_ops INSERT:quality_assessments.classification'),
  ('ct_ops INSERT:quality_assessments.observations'),('ct_ops INSERT:quality_assessments.idempotency_key'),
  ('ct_ops SELECT:inventory_movements.id'),('ct_ops SELECT:inventory_movements.lot_id'),
  ('ct_ops SELECT:inventory_movements.movement_type'),('ct_ops SELECT:inventory_movements.quantity_kg'),
  ('ct_ops SELECT:inventory_movements.performed_by'),('ct_ops SELECT:inventory_movements.idempotency_key'),
  ('ct_ops INSERT:inventory_movements.lot_id'),('ct_ops INSERT:inventory_movements.movement_type'),
  ('ct_ops INSERT:inventory_movements.quantity_kg'),('ct_ops INSERT:inventory_movements.performed_by'),
  ('ct_ops INSERT:inventory_movements.idempotency_key'),
  -- Fase 4 (migración 0700). Motivo y marca de merma para ajustes; UPDATE(updated_at) solo permite el bloqueo
  -- FOR UPDATE del lote. Siguen sin order_id ni reservation_id: no hay vía a reservas, cierres ni pedidos.
  ('ct_ops SELECT:inventory_movements.is_loss'),('ct_ops SELECT:inventory_movements.reason'),
  ('ct_ops INSERT:inventory_movements.is_loss'),('ct_ops INSERT:inventory_movements.reason'),
  ('ct_ops UPDATE:coffee_lots.updated_at'))
select test.ok(not exists(select k from actual except select k from expected)
  and not exists(select k from expected except select k from actual), 'lista blanca de columnas de roles técnicos');
-- Rechazo por la causa prevista: un «permission denied» también es 42501 y no debe contar como éxito.
create function test.rejected(cmd text, expected text default '42501', message text default 'insufficient_privilege')
returns void language plpgsql security invoker as $$
begin
  begin
    execute cmd;
  exception when others then
    if sqlstate = expected and sqlerrm = message then return; end if;
    raise;
  end;
  raise exception 'Aceptado indebidamente: %', cmd;
end $$;
grant execute on function test.rejected(text,text,text) to authenticated;

-- S02, S06 a S09. Acceso por tabla, incluidas filas de otros usuarios en un mismo pedido comercial.
create function test.matrix(actor int, expected int[]) returns void language plpgsql security invoker as $$
declare t text;
begin
  foreach t in array array['profiles','producers','coffee_lots','quality_assessments','orders',
    'order_items','inventory_movements','payments','order_status_history','audit_logs'] loop
    perform test.denied(format('insert into public.%I default values',t));
    perform test.denied(format('update public.%I set id=id',t));
    perform test.denied(format('delete from public.%I',t));
    perform test.denied(format('truncate public.%I cascade',t));
    perform test.denied(format('insert into public.%I (id) values (gen_random_uuid()) on conflict (id) do update set id=excluded.id',t));
    if actor=0 then perform test.denied(format('select id from public.%I',t)); end if;
  end loop;
  if actor=0 then return; end if;
  perform test.ok(array[(select count(id) from public.profiles),(select count(id) from public.producers),
    (select count(id) from public.coffee_lots),(select count(id) from public.quality_assessments),
    (select count(id) from public.orders),(select count(id) from public.order_items),
    (select count(id) from public.inventory_movements),(select count(id) from public.payments),
    (select count(id) from public.order_status_history),(select count(id) from public.audit_logs)]::int[]
      = expected,'visibilidad actor '||actor);
  perform test.denied('select reference from public.payments');
  perform test.denied('select idempotency_key from public.orders');
  perform test.denied('select idempotency_key from public.producers');
  perform test.denied('select idempotency_key from public.quality_assessments');
  perform test.denied('select note from public.order_status_history');
  perform test.denied('select private.session_actor_id()');
  perform test.denied('select private.authorize_admin(test.id(1))');
  if actor in (2,3) then
    perform test.ok(not exists(select from public.producers where distributor_id<>test.id(actor))
      and not exists(select from public.coffee_lots where distributor_id<>test.id(actor))
      and not exists(select from public.orders where distributor_id<>test.id(actor))
      and not exists(select from public.inventory_movements where lot_id<>test.id(20+actor)), 'aislamiento D');
  elsif actor in (4,5) then
    perform test.ok(not exists(select from public.orders where buyer_id<>test.id(actor))
      and not exists(select from public.payments where order_id=test.id(case when actor=4 then 42 else 41 end)), 'aislamiento C');
  end if;
end $$;
grant execute on function test.matrix(int,int[]) to authenticated,anon;
set role anon;
select test.matrix(0,null);
select test.denied($c$select public.editar_contacto('A',null)$c$);
reset role;
select test.claims(1);
set role authenticated;
select test.matrix(1,array[7,2,2,2,3,3,5,3,3,1]);
reset role;
select test.claims(2);
set role authenticated;
select test.matrix(2,array[1,1,1,1,2,2,3,2,2,0]);
reset role;
select test.claims(3);
set role authenticated;
select test.matrix(3,array[1,1,1,1,1,1,2,1,1,0]);
reset role;
select test.claims(4);
set role authenticated;
select test.matrix(4,array[1,0,0,0,2,2,0,2,2,0]);
reset role;
select test.claims(5);
set role authenticated;
select test.matrix(5,array[1,0,0,0,1,1,0,1,1,0]);
reset role;
select test.claims(6);
set role authenticated;
select test.matrix(6,array[0,0,0,0,0,0,0,0,0,0]);
reset role;
select test.claims(7);
set role authenticated;
select test.matrix(7,array[0,0,0,0,0,0,0,0,0,0]);
reset role;

-- S03 parcial. No son tokens reales de Supabase.
select test.claims(1,102);
set role authenticated;
select test.ok(private.actor_role() is null,'identidad distinta');
reset role;
select test.claims(1);
delete from auth.sessions where id=test.id(101);
set role authenticated;
select test.ok(private.actor_role() is null,'sesión cerrada');
select test.denied($c$select public.editar_contacto('Prohibido',null)$c$);
reset role;
select test.claims(1,201);
set role authenticated;
select test.ok(private.actor_role()='admin','segunda sesión');
reset role;
insert into auth.sessions(id,user_id) values(test.id(101),test.id(1));
select test.claims(1);
set request.jwt.claims from current;
do $$begin perform set_config('request.jwt.claims',(auth.jwt() || jsonb_build_object('exp',1))::text,false); end$$;
set role authenticated;
select test.ok(private.actor_role() is null,'token inválido');
reset role;
select test.claims(1);
set request.jwt.claims from current;
do $$begin perform set_config('request.jwt.claims',(auth.jwt() || jsonb_build_object('is_anonymous',true))::text,false); end$$;
set role authenticated;
select test.ok(private.actor_role() is null,'token inválido');
reset role;
select test.claims(1);
set request.jwt.claims from current;
do $$begin perform set_config('request.jwt.claims',(auth.jwt() || jsonb_build_object('session_id','no-uuid'))::text,false); end$$;
set role authenticated;
select test.ok(private.actor_role() is null,'token inválido');
reset role;
select test.claims(1);
set request.jwt.claims from current;
do $$begin perform set_config('request.jwt.claims',(auth.jwt() || jsonb_build_object('email','otro@example.invalid'))::text,false); end$$;
set role authenticated;
select test.ok(private.actor_role() is null,'token inválido');
reset role;
select test.claims(1);
set request.jwt.claims from current;
do $$begin perform set_config('request.jwt.claims',(auth.jwt() || jsonb_build_object('amr','[]'::jsonb))::text,false); end$$;
set role authenticated;
select test.ok(private.actor_role() is null,'token inválido');
reset role;

-- S04, S05, S11. Comprobar las cuatro firmas privadas y las cuatro públicas.
select test.claims(4);
do $$begin perform set_config('request.jwt.claims',(auth.jwt() || '{"user_metadata":{"role":"admin","is_active":true}}')::text,false); end$$;
set role authenticated;
select test.ok(private.actor_role()='buyer','metadatos no conceden acceso');
select test.denied($c$select public.asignar_rol(test.id(4),'admin')$c$);
select test.denied($c$select private.asignar_rol(test.id(4),'admin')$c$);
select test.denied('select public.cambiar_actividad(test.id(1),false)');
select test.denied('select private.cambiar_actividad(test.id(1),false)');
select test.denied($c$select public.registrar_perfil(test.id(8),'Nombre','u8@example.invalid','buyer')$c$);
select test.denied($c$select private.registrar_perfil(test.id(8),'Nombre','u8@example.invalid','buyer')$c$);
select test.denied($c$select public.editar_contacto('Nombre',null,test.id(1))$c$,'42883');
begin;
select private.editar_contacto('Perfil ficticio','123');
rollback;
begin;
select public.editar_contacto('Perfil ficticio','123');
select test.ok(private.actor_role() is null,'exigir nueva sesión tras editar');
reset role;
select test.ok((select phone='123' and role='buyer' from public.profiles where id=test.id(4)), 'contacto');
rollback;
reset role;
select test.claims(1);
set role authenticated;
select test.denied('select public.cambiar_actividad(test.id(1),false)');
select test.rejected($c$select public.asignar_rol(test.id(2),'buyer')$c$);
select test.rejected($c$select private.asignar_rol(test.id(3),'admin')$c$);
select test.denied($c$select public.asignar_rol(test.id(8),'invalido')$c$,'22023');
select public.registrar_perfil(test.id(8),'Nombre','u8@example.invalid','buyer');
select private.registrar_perfil(test.id(8),'Nombre','u8@example.invalid','buyer');
select test.ok((select count(*)=1 from public.audit_logs where entity_id=test.id(8)), 'alta idempotente');
select public.cambiar_actividad(test.id(8),true);
select private.asignar_rol(test.id(8),'distributor');
select test.ok((select not is_active from public.profiles where id=test.id(8)),'inactivar al reasignar');
select private.cambiar_actividad(test.id(8),true);
reset role;
select test.claims(8);
set role authenticated;
select test.ok(private.actor_role() is null,'sesión anterior al cambio de rol');
reset role;

-- Regresión de guard_profile (relevo 14-dic-2026): con plan genérico las subconsultas de las
-- políticas read_ct_ops siempre se planifican. Antes de 0500 fallaban con «permission denied».
select count(*) as audit_before from public.audit_logs \gset
select test.claims(1);
set role authenticated;
set plan_cache_mode = force_generic_plan;
select public.cambiar_actividad(test.id(8),false);
select public.cambiar_actividad(test.id(8),true);
select public.asignar_rol(test.id(8),'buyer');
-- Perfiles con productores, lotes o pedidos no cambian de rol: D2, D3 y C4.
select test.rejected($c$select public.asignar_rol(test.id(2),'buyer')$c$);
select test.rejected($c$select private.asignar_rol(test.id(3),'buyer')$c$);
select test.rejected($c$select public.asignar_rol(test.id(4),'distributor')$c$);
reset plan_cache_mode;
select test.rejected($c$select public.asignar_rol(test.id(4),'distributor')$c$);
reset role;
select test.ok((select role='buyer' and not is_active from public.profiles where id=test.id(8)),'rol con plan genérico');
select test.ok((select role='distributor' and is_active from public.profiles where id=test.id(2))
  and (select role='distributor' and is_active from public.profiles where id=test.id(3))
  and (select role='buyer' and is_active from public.profiles where id=test.id(4)), 'vínculos protegen el rol');
-- Solo las tres operaciones aceptadas dejan auditoría; los rechazos no.
select test.ok((select count(*) from public.audit_logs) = :audit_before + 3, 'auditoría solo de éxitos');
