-- Restricción entre filas de la sección 5.2. Ninguna RPC ni permiso para cobrar.
begin;
grant ct_ops to postgres;
grant create on schema private to ct_ops;
create function private.check_payment() returns trigger
language plpgsql volatile security invoker set search_path = '' as $$
declare
  cap numeric;
  original public.payments%rowtype;
  confirmed numeric;
  refunded numeric;
  cancelled boolean;
  net numeric;
begin
  if current_setting('transaction_isolation') <> 'read committed'
     or private.actor_role() is null or private.actor_role() not in ('admin','distributor')
     or new.recorded_by is distinct from private.session_actor_id() then
    raise insufficient_privilege;
  end if;
  select total_amount into cap from public.orders
    where id = new.order_id and status in ('confirmado','en_despacho','entregado')
      and (private.actor_role() = 'admin' or distributor_id = private.session_actor_id())
    for update;
  if not found then raise insufficient_privilege; end if;
  if new.event_type = 'registro' then return new; end if;

  -- Sentencias separadas tras obtener el bloqueo común, incluso si hubo espera.
  select * into original from public.payments
    where id = new.original_payment_id and order_id = new.order_id and event_type = 'registro';
  if not found or original.method <> new.method then raise check_violation; end if;
  select coalesce(sum(amount) filter (where event_type = 'confirmacion'),0),
         coalesce(sum(amount) filter (where event_type in ('devolucion_parcial','devolucion_total')),0),
         coalesce(bool_or(event_type = 'anulacion'),false)
    into confirmed, refunded, cancelled from public.payments
    where order_id = new.order_id and original_payment_id = original.id;
  if cancelled then raise check_violation; end if;
  if new.event_type in ('confirmacion','anulacion') then
    if new.event_type = 'anulacion' and confirmed > 0 then
      raise check_violation using message = case when refunded > 0 then 'PAGO_CON_DEVOLUCIONES' else 'PAGO_YA_CONFIRMADO' end;
    end if;
    if confirmed <> 0 or refunded <> 0 or new.amount <> original.amount then raise check_violation; end if;
    if new.event_type = 'confirmacion' then
      select coalesce(sum(case when event_type = 'confirmacion' then amount
        when event_type in ('devolucion_parcial','devolucion_total') then -amount else 0 end),0)
        into net from public.payments where order_id = new.order_id;
      if net < 0 or net + new.amount > cap then raise check_violation; end if;
    end if;
  elsif confirmed <> original.amount or new.amount + refunded > confirmed
      or (new.event_type = 'devolucion_total') <> (new.amount + refunded = confirmed) then
    raise check_violation;
  end if;
  return new;
end $$;
create trigger payment_integrity before insert on public.payments for each row execute function private.check_payment();
alter function private.check_payment() owner to ct_ops;
revoke all on function private.check_payment() from public, anon, authenticated, service_role;
revoke create on schema private from ct_ops;
revoke ct_ops from postgres;
commit;
