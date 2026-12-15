-- La única lectura elevada de Auth corresponde a la identidad de la petición.
begin;
grant ct_identity, ct_ops to postgres;
grant create on schema private to ct_identity, ct_ops;

create function private.session_actor_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  token jsonb;
  actor uuid;
  sid uuid;
  login_at timestamptz;
begin
  token := auth.jwt();
  actor := (token->>'sub')::uuid;
  sid := (token->>'session_id')::uuid;
  if (token->>'role' = 'authenticated' and token->>'is_anonymous' = 'false'
      and (token->>'exp')::bigint > extract(epoch from statement_timestamp())
      and actor is not null and sid is not null and actor = auth.uid()) is not true then
    return null;
  end if;
  -- El instante de autenticación por contraseña permanece al renovar el JWT.
  select min(to_timestamp((m->>'timestamp')::bigint)) into login_at
    from jsonb_array_elements(token->'amr') m where m->>'method' = 'password';
  if exists (
    select 1 from auth.sessions s join auth.users u on u.id = s.user_id
    where s.id = sid and s.user_id = actor and u.email_confirmed_at is not null
      and not u.is_anonymous and lower(u.email) = lower(token->>'email')
      and s.created_at >= login_at - interval '1 second'
  ) then return actor; end if;
  return null;
exception when data_exception then return null;
end $$;
alter function private.session_actor_id() owner to postgres;
revoke all on function private.session_actor_id() from public, anon, authenticated, service_role;
-- S22 pendiente. Ninguna ruta autenticada operativa tras aplicar las migraciones.
-- El entorno desechable abre la firma a los dos roles técnicos en su propio clúster.
revoke execute on function private.session_actor_id() from ct_identity, ct_ops;

grant select(id, role, is_active) on public.profiles to ct_identity;
create policy identity_self on public.profiles for select to ct_identity using (
  is_active and id = (select private.session_actor_id())
  and email = lower(current_setting('request.jwt.claims', true)::jsonb->>'email')
  and updated_at < (
    select min(to_timestamp((m->>'timestamp')::bigint)) - interval '1 second'
    from jsonb_array_elements(current_setting('request.jwt.claims',true)::jsonb->'amr') m
    where m->>'method' = 'password'
  )
);

create function private.actor_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = (select private.session_actor_id()) and is_active
$$;
alter function private.actor_role() owner to ct_identity;
revoke all on function private.actor_role() from public, anon, authenticated, service_role;
grant execute on function private.actor_role() to authenticated, ct_ops;

-- Lectura directa. Sin privilegios de escritura, también para el administrador funcional.
grant select on public.profiles, public.producers, public.coffee_lots, public.quality_assessments,
  public.order_items, public.inventory_movements, public.audit_logs to authenticated;
grant select(id, buyer_id, distributor_id, status, currency, total_amount, created_at, updated_at)
  on public.orders to authenticated;
grant select(id, order_id, original_payment_id, event_type, amount, method, paid_at, created_at)
  on public.payments to authenticated;
grant select(id, order_id, previous_status, new_status, created_at)
  on public.order_status_history to authenticated;

-- Solo permisos necesarios para perfiles, su auditoría y la comprobación de vínculos.
grant select on public.profiles to ct_ops;
grant select(distributor_id) on public.producers, public.coffee_lots to ct_ops;
grant select(distributor_id, buyer_id) on public.orders to ct_ops;
grant insert(id, full_name, email, role), update(full_name, phone, role, is_active) on public.profiles to ct_ops;
grant insert(actor_id, action, entity_type, entity_id, metadata) on public.audit_logs to ct_ops;

create policy read_authenticated on public.profiles for select to authenticated using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and id = (select auth.uid()))
  or ((select private.actor_role()) = 'buyer' and id = (select auth.uid()))
);
create policy read_authenticated on public.producers for select to authenticated using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and distributor_id = (select auth.uid()))
);
create policy read_authenticated on public.coffee_lots for select to authenticated using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and distributor_id = (select auth.uid()))
);
create policy read_authenticated on public.quality_assessments for select to authenticated using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and exists (select 1 from public.coffee_lots l where l.id = lot_id and l.distributor_id = (select auth.uid())))
);
create policy read_authenticated on public.orders for select to authenticated using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and distributor_id = (select auth.uid()))
  or ((select private.actor_role()) = 'buyer' and buyer_id = (select auth.uid()))
);
create policy read_authenticated on public.order_items for select to authenticated using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and distributor_id = (select auth.uid()) and exists (select 1 from public.orders o where o.id = order_items.order_id and o.distributor_id = (select auth.uid())))
  or ((select private.actor_role()) = 'buyer' and exists (select 1 from public.orders o where o.id = order_items.order_id and o.buyer_id = (select auth.uid())))
);
create policy read_authenticated on public.inventory_movements for select to authenticated using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and exists (select 1 from public.coffee_lots l where l.id = lot_id and l.distributor_id = (select auth.uid())))
);
create policy read_authenticated on public.payments for select to authenticated using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and exists (select 1 from public.orders o where o.id = payments.order_id and o.distributor_id = (select auth.uid())))
  or ((select private.actor_role()) = 'buyer' and exists (select 1 from public.orders o where o.id = payments.order_id and o.buyer_id = (select auth.uid())))
);
create policy read_authenticated on public.order_status_history for select to authenticated using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and exists (select 1 from public.orders o where o.id = order_status_history.order_id and o.distributor_id = (select auth.uid())))
  or ((select private.actor_role()) = 'buyer' and exists (select 1 from public.orders o where o.id = order_status_history.order_id and o.buyer_id = (select auth.uid())))
);
create policy read_authenticated on public.audit_logs for select to authenticated using (
  (select private.actor_role()) = 'admin'
);

-- Políticas internas. Los permisos de módulos posteriores permanecen retirados.
create policy read_ct_ops on public.profiles for select to ct_ops using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and (id = (select private.session_actor_id()) or (role = 'buyer' and is_active and exists (
    select 1 from public.orders o where o.buyer_id = profiles.id and o.distributor_id = (select private.session_actor_id())))))
  or ((select private.actor_role()) = 'buyer' and (id = (select private.session_actor_id()) or (role = 'distributor' and is_active)))
);
create policy read_ct_ops on public.producers for select to ct_ops using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and distributor_id = (select private.session_actor_id()))
  or ((select private.actor_role()) = 'buyer' and exists (select 1 from public.coffee_lots l where l.producer_id = producers.id and l.distributor_id = producers.distributor_id))
);
create policy read_ct_ops on public.coffee_lots for select to ct_ops using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and distributor_id = (select private.session_actor_id()))
  or ((select private.actor_role()) = 'buyer' and ((status = 'activo' and is_published and price_per_kg > 0) or exists (
    select 1 from public.order_items i join public.orders o on o.id = i.order_id
    where i.lot_id = coffee_lots.id and o.buyer_id = (select private.session_actor_id()))))
);
create policy read_ct_ops on public.quality_assessments for select to ct_ops using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and exists (select 1 from public.coffee_lots l where l.id = lot_id and l.distributor_id = (select private.session_actor_id())))
  or ((select private.actor_role()) = 'buyer' and exists (select 1 from public.coffee_lots l where l.id = lot_id))
);
create policy read_ct_ops on public.orders for select to ct_ops using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and distributor_id = (select private.session_actor_id()))
  or ((select private.actor_role()) = 'buyer' and buyer_id = (select private.session_actor_id()))
);
create policy read_ct_ops on public.order_items for select to ct_ops using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and distributor_id = (select private.session_actor_id()) and exists (select 1 from public.orders o where o.id = order_items.order_id and o.distributor_id = (select private.session_actor_id())))
  or ((select private.actor_role()) = 'buyer' and exists (select 1 from public.orders o where o.id = order_items.order_id and o.buyer_id = (select private.session_actor_id())))
);
create policy read_ct_ops on public.inventory_movements for select to ct_ops using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and exists (select 1 from public.coffee_lots l where l.id = lot_id and l.distributor_id = (select private.session_actor_id())))
  or ((select private.actor_role()) = 'buyer' and exists (select 1 from public.coffee_lots l where l.id = lot_id))
);
create policy read_ct_ops on public.payments for select to ct_ops using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and exists (select 1 from public.orders o where o.id = payments.order_id and o.distributor_id = (select private.session_actor_id())))
  or ((select private.actor_role()) = 'buyer' and exists (select 1 from public.orders o where o.id = payments.order_id and o.buyer_id = (select private.session_actor_id())))
);
create policy read_ct_ops on public.order_status_history for select to ct_ops using (
  (select private.actor_role()) = 'admin'
  or ((select private.actor_role()) = 'distributor' and exists (select 1 from public.orders o where o.id = order_status_history.order_id and o.distributor_id = (select private.session_actor_id())))
  or ((select private.actor_role()) = 'buyer' and exists (select 1 from public.orders o where o.id = order_status_history.order_id and o.buyer_id = (select private.session_actor_id())))
);
create policy read_ct_ops on public.audit_logs for select to ct_ops using (
  (select private.actor_role()) = 'admin'
);
create policy profile_registration on public.profiles for insert to ct_ops
  with check ((select private.actor_role()) = 'admin' and not is_active);
create policy profile_change on public.profiles for update to ct_ops
  using ((select private.actor_role()) = 'admin' or
    ((select private.actor_role()) in ('buyer','distributor') and id = (select private.session_actor_id())))
  with check ((select private.actor_role()) = 'admin' or
    ((select private.actor_role()) in ('buyer','distributor') and id = (select private.session_actor_id())));
create policy audit_action on public.audit_logs for insert to ct_ops
  with check ((select private.actor_role()) is not null and actor_id = (select private.session_actor_id()));

create policy add_producers on public.producers for insert to ct_ops
  with check (created_by = (select private.session_actor_id()) and ((select private.actor_role()) = 'admin' or
    ((select private.actor_role()) = 'distributor' and distributor_id = (select private.session_actor_id()))));
create policy change_producers on public.producers for update to ct_ops
  using ((select private.actor_role()) = 'admin' or
    ((select private.actor_role()) = 'distributor' and distributor_id = (select private.session_actor_id())));
create policy add_coffee_lots on public.coffee_lots for insert to ct_ops
  with check ((select private.actor_role()) = 'admin' or
    ((select private.actor_role()) = 'distributor' and distributor_id = (select private.session_actor_id())));
create policy change_coffee_lots on public.coffee_lots for update to ct_ops
  using ((select private.actor_role()) = 'admin' or
    ((select private.actor_role()) = 'distributor' and distributor_id = (select private.session_actor_id())));
create policy assess on public.quality_assessments for insert to ct_ops with check (
  assessed_by = (select private.session_actor_id()) and ((select private.actor_role()) = 'admin'
    or ((select private.actor_role()) = 'distributor' and exists (select 1 from public.coffee_lots l
      where l.id = lot_id and l.distributor_id = (select private.session_actor_id()))))
);
create policy add_order on public.orders for insert to ct_ops with check (
  (select private.actor_role()) = 'buyer' and buyer_id = (select private.session_actor_id()) and status = 'pendiente'
);
create policy order_transition on public.orders for update to ct_ops
  using ((select private.actor_role()) = 'admin'
    or ((select private.actor_role()) = 'distributor' and distributor_id = (select private.session_actor_id()))
    or ((select private.actor_role()) = 'buyer' and buyer_id = (select private.session_actor_id()) and status = 'pendiente'))
  with check ((select private.actor_role()) = 'admin'
    or ((select private.actor_role()) = 'distributor' and distributor_id = (select private.session_actor_id()))
    or ((select private.actor_role()) = 'buyer' and buyer_id = (select private.session_actor_id()) and status = 'cancelado'));
create policy add_item on public.order_items for insert to ct_ops with check (
  (select private.actor_role()) = 'buyer' and exists (
    select 1 from public.orders o join public.coffee_lots l on l.distributor_id = o.distributor_id
    join public.profiles d on d.id = o.distributor_id
    where o.id = order_items.order_id and o.status = 'pendiente' and o.buyer_id = (select private.session_actor_id())
      and l.id = order_items.lot_id and l.status = 'activo' and l.is_published
      and l.price_per_kg = order_items.price_per_kg and d.role = 'distributor' and d.is_active)
);
create policy add_movement on public.inventory_movements for insert to ct_ops with check (
  performed_by = (select private.session_actor_id())
  and ((select private.actor_role()) = 'admin' or (
    (select private.actor_role()) = 'distributor' and movement_type in ('entry','reservation','release','dispatch')
    and exists (select 1 from public.coffee_lots l where l.id = lot_id and l.distributor_id = (select private.session_actor_id()))))
  and (movement_type <> 'entry' or exists (select 1 from public.coffee_lots l
    where l.id = lot_id and l.received_weight_kg = quantity_kg))
);
create policy add_payment on public.payments for insert to ct_ops with check (
  recorded_by = (select private.session_actor_id()) and ((select private.actor_role()) = 'admin'
    or ((select private.actor_role()) = 'distributor' and exists (select 1 from public.orders o
      where o.id = order_id and o.distributor_id = (select private.session_actor_id()))))
);
create policy add_history on public.order_status_history for insert to ct_ops with check (
  changed_by = (select private.session_actor_id()) and ((select private.actor_role()) = 'admin'
    or exists (select 1 from public.orders o where o.id = order_id and (
      ((select private.actor_role()) = 'distributor' and o.distributor_id = (select private.session_actor_id()))
      or ((select private.actor_role()) = 'buyer' and o.buyer_id = (select private.session_actor_id())
        and o.status = new_status and ((previous_status is null and new_status = 'pendiente')
          or (previous_status = 'pendiente' and new_status = 'cancelado'))))))
);

revoke create on schema private from ct_identity, ct_ops;
revoke ct_identity, ct_ops from postgres;
commit;
