-- Mantenimiento de un solo uso con psql -X -v admin_id=<UUID> -v admin_name=<nombre>.
-- La transacción no deja funciones públicas ni permisos persistentes.
\set ON_ERROR_STOP on
begin;
select set_config('cafetrack.bootstrap_id', :'admin_id', true) as bootstrap_id,
       set_config('cafetrack.bootstrap_name', :'admin_name', true) as bootstrap_name \gset
do $$
declare target uuid := current_setting('cafetrack.bootstrap_id')::uuid;
begin
  perform pg_advisory_xact_lock(182715, 2);
  if exists (select 1 from public.profiles where role = 'admin')
     or exists (select 1 from public.audit_logs where action = 'alta_inicial') then
    raise exception 'Alta inicial ya utilizada';
  end if;
  insert into public.profiles(id,full_name,email,role,is_active)
    select id,btrim(current_setting('cafetrack.bootstrap_name')),lower(email),'admin',true
    from auth.users where id = target and email_confirmed_at is not null and not is_anonymous;
  if not found then raise exception 'Identidad sin confirmar'; end if;
  insert into public.audit_logs(action,entity_type,entity_id) values ('alta_inicial','profiles',target);
end $$;
commit;
