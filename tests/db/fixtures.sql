-- Datos ficticios de prueba. Estos objetos no forman parte de ninguna migración.
create schema test;
grant usage on schema test to authenticated, anon, ct_identity, ct_ops;
create function test.id(n integer) returns uuid language sql immutable as $$
  select lpad(n::text,32,'0')::uuid
$$;
create function test.ok(valid boolean, label text) returns void language plpgsql as $$
begin
  if valid is not true then raise exception 'Fallo: %', label; end if;
end $$;
create function test.denied(cmd text, expected text default '42501') returns void language plpgsql security invoker as $$
begin
  begin
    execute cmd;
  exception when others then
    if sqlstate = expected then return; end if;
    raise;
  end;
  raise exception 'Aceptado indebidamente: %', cmd;
end $$;
-- Rechazo por la causa prevista: SQLSTATE y, si se indica, nombre de restricción o índice (expresión
-- regular sobre CONSTRAINT_NAME) y mensaje exacto. Una causa distinta es un fallo de la prueba.
create function test.fails(cmd text, expected text, cons text default null, msg text default null)
returns void language plpgsql security invoker as $$
declare got text; name text;
begin
  begin
    execute cmd;
  exception when others then
    get stacked diagnostics name = constraint_name;
    got := sqlstate;
    if got = expected and (cons is null or name ~ cons) and (msg is null or sqlerrm = msg) then return; end if;
    raise exception 'Causa distinta en [%]: esperado % / % / %, obtenido % / % / %',
      cmd, expected, cons, msg, got, name, sqlerrm;
  end;
  raise exception 'Aceptado indebidamente: %', cmd;
end $$;
-- Resumen del estado de perfiles y auditoría, leído sin RLS solo para comparar efectos.
create function test.state() returns text language sql security definer set search_path = '' as $$
  select md5((select coalesce(string_agg(p::text, '|' order by p.id), '') from public.profiles p)
    || (select count(*)::text from public.audit_logs))
$$;
-- Resultado de una orden como texto: 'ok:cambia', 'ok:sin cambios' o 'SQLSTATE:mensaje'. Revierte sus efectos.
create function test.outcome(cmd text) returns text language plpgsql security invoker as $$
declare before_state text := test.state();
begin
  begin
    execute cmd;
    raise exception using errcode = 'P0099', message = test.state();
  exception when others then
    if sqlstate = 'P0099' then
      return 'ok:' || case when sqlerrm = before_state then 'sin cambios' else 'cambia' end;
    end if;
    return sqlstate || ':' || sqlerrm;
  end;
end $$;
-- Constructores de movimientos y pagos para pruebas de integridad. Solo con n, lot, ord y resv numéricos de test.id().
create function test.mov(n int, typ text, lot int, ord int default null, resv int default null,
  qty numeric default 10, loss boolean default false, why text default null) returns void language sql as $$
  insert into public.inventory_movements(id,lot_id,order_id,movement_type,reservation_id,quantity_kg,
    performed_by,is_loss,reason,idempotency_key)
  values (test.id(n), test.id(lot), test.id(ord), typ, test.id(resv), qty, test.id(1), loss, why, gen_random_uuid())
$$;
create function test.pay(n int, ord int, typ text, orig int default null, amt numeric default 100,
  m text default 'efectivo', who int default 1) returns void language sql as $$
  insert into public.payments(id,order_id,original_payment_id,event_type,amount,method,paid_at,recorded_by,reason,idempotency_key)
  values (test.id(n), test.id(ord), test.id(orig), typ, amt, m,
    case when typ in ('confirmacion','devolucion_parcial','devolucion_total') then now() end, test.id(who),
    case when typ in ('anulacion','devolucion_parcial','devolucion_total') then 'Motivo ficticio' end,
    gen_random_uuid())
$$;
grant execute on function test.fails(text,text,text,text), test.outcome(text), test.state(),
  test.pay(int,int,text,int,numeric,text,int) to authenticated, ct_ops;

-- Solo el operador del entorno temporal prepara la identidad de la petición.
create function test.claims(n int, sid int default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',test.id(n),'role','authenticated',
    'session_id',test.id(coalesce(sid,100+n)),'email','u'||n||'@example.invalid',
    'exp',extract(epoch from now())::bigint+3600,'is_anonymous',false,
    'amr',jsonb_build_array(jsonb_build_object('method','password',
      'timestamp',(select floor(extract(epoch from created_at))::bigint from auth.sessions where id=test.id(coalesce(sid,100+n))))))::text,false);
end $$;
grant execute on function test.ok(boolean,text), test.denied(text,text), test.id(int)
  to anon, authenticated, ct_ops, ct_identity;
revoke execute on function test.claims(int,int) from public;
insert into auth.users(id,email,email_confirmed_at)
  select test.id(i),'u'||i||'@example.invalid',now() from generate_series(1,9) i;
insert into auth.sessions(id,user_id) select test.id(i+100),test.id(i) from generate_series(1,9) i;
insert into auth.sessions(id,user_id) values (test.id(201),test.id(1));
-- Antes de abrir exclusivamente la simulación, verificar el bloqueo predeterminado.
select test.ok(not has_function_privilege(r,'private.session_actor_id()','execute'), 'cierre S22')
  from unnest(array['ct_ops','ct_identity','anon','authenticated','service_role']) r;
select test.claims(1);
set role authenticated;
select test.denied('select private.actor_role()');
reset role;

-- Solo en el clúster efímero. No constituye una prueba S22.
grant execute on function private.session_actor_id() to ct_identity, ct_ops;
\set admin_id '00000000-0000-0000-0000-000000000001'
\set admin_name 'Administradora ficticia'
\i supabase/maintenance/primer-admin.sql
insert into public.profiles(id,email,full_name,role,is_active)
  select test.id(i),'u'||i||'@example.invalid','Perfil ficticio '||i,
    case when i in (2,3) then 'distributor' when i=9 then 'admin' else 'buyer' end,i<>6
  from unnest(array[2,3,4,5,6,9]) i;
-- Fechas de cuentas previas al inicio de sesión.
alter table public.profiles disable trigger touch;
update public.profiles set updated_at = now()-interval '1 day';
alter table public.profiles enable trigger touch;
insert into public.producers(id, distributor_id, created_by, name,department,province,district,locality)
  select test.id(10+i),test.id(i),test.id(1),'Productor ficticio','D','P','T','L' from generate_series(2,3) i;
insert into public.coffee_lots(id,code,producer_id,distributor_id,variety,received_at,process_type,received_weight_kg)
  select test.id(20+i),'FICTICIO-'||i,test.id(10+i),test.id(i),'Prueba',now(),'washed',100 from generate_series(2,3) i;
insert into public.quality_assessments(lot_id,assessed_by,classification)
  select test.id(20+i),test.id(i),'Ficticia' from generate_series(2,3) i;
insert into public.inventory_movements(id,lot_id,movement_type,quantity_kg,performed_by,idempotency_key)
  select test.id(30+i),test.id(20+i),'entry',100,test.id(i),gen_random_uuid() from generate_series(2,3) i;
-- Pedidos 41 y 42 comparten vendedor. 41 y 43 comparten comprador.
insert into public.orders(id, buyer_id, distributor_id, status, total_amount,idempotency_key)
  select test.id(n),test.id(b),test.id(s),'confirmado',100,gen_random_uuid()
  from (values(41,4,2),(42,5,2),(43,4,3)) as f(n,b,s);
insert into public.order_items(order_id,lot_id,distributor_id,quantity_kg,price_per_kg)
  select test.id(n),test.id(20+s),test.id(s),10,10 from (values(41,2),(42,2),(43,3)) as f(n,s);
insert into public.order_status_history(order_id,previous_status,new_status,changed_by,idempotency_key)
  select id,'pendiente','confirmado',distributor_id,gen_random_uuid() from public.orders;
insert into public.inventory_movements(id,lot_id,order_id,movement_type,quantity_kg,performed_by,idempotency_key)
  select test.id(n+10),test.id(20+s),test.id(n),'reservation',10,test.id(s),gen_random_uuid()
  from (values(41,2),(42,2),(43,3)) as f(n,s);
insert into public.payments(id,order_id,event_type,amount,method,recorded_by,idempotency_key)
  select test.id(n+20),test.id(n),'registro',100,'efectivo',test.id(1),gen_random_uuid() from generate_series(41,43) n;
