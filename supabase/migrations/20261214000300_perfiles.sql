begin;
grant ct_ops to postgres;
grant create on schema private to ct_ops;

-- Todas las decisiones administrativas comparten un bloqueo hasta fin de transacción.
-- Una consulta nueva tras la espera vuelve a comprobar el rol y el último administrador.
create function private.authorize_admin(target uuid) returns uuid
language plpgsql volatile security invoker set search_path = '' as $$
declare actor uuid;
begin
  if current_setting('transaction_isolation') <> 'read committed'
     or private.actor_role() is distinct from 'admin' then
    raise insufficient_privilege;
  end if;
  perform pg_advisory_xact_lock(182715, 2);
  actor := private.session_actor_id();
  if target is null or actor is null or actor = target or private.actor_role() is distinct from 'admin' then
    raise insufficient_privilege;
  end if;
  return actor;
end $$;

create function private.guard_profile() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if (old.role, old.is_active) is distinct from (new.role, new.is_active) then
    perform private.authorize_admin(old.id);
    if old.role = 'admin' and old.is_active and not exists (
      select 1 from public.profiles where id <> old.id and is_active and role = 'admin'
    ) then raise insufficient_privilege; end if;
    if old.role <> new.role and (
      new.is_active or exists (select 1 from public.producers where distributor_id = old.id)
      or exists (select 1 from public.coffee_lots where distributor_id = old.id)
      or exists (select 1 from public.orders where old.id in (buyer_id, distributor_id))
    ) then raise insufficient_privilege; end if;
  end if;
  return new;
end $$;
create trigger guard_profile before update on public.profiles
  for each row execute function private.guard_profile();

create function private.editar_contacto(p_nombre text, p_telefono text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.session_actor_id();
begin
  if actor is null or private.actor_role() is null then raise insufficient_privilege; end if;
  if p_nombre is null or btrim(p_nombre) = '' or length(p_nombre) > 120 or length(p_telefono) > 30 then
    raise invalid_parameter_value;
  end if;
  perform 1 from public.profiles where id = actor for update;
  if not found or private.actor_role() is null then raise insufficient_privilege; end if;
  -- Se audita antes del UPDATE porque el nuevo updated_at exige volver a autenticarse.
  insert into public.audit_logs(actor_id,action,entity_type,entity_id)
    values (actor,'editar_contacto','profiles',actor);
  update public.profiles set full_name = btrim(p_nombre), phone = nullif(btrim(p_telefono),'') where id = actor;
  if not found then raise insufficient_privilege; end if;
end $$;

create function private.registrar_perfil(p_id uuid, p_nombre text, p_email text, p_rol text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.authorize_admin(p_id);
begin
  if p_rol is null or p_rol not in ('admin','distributor','buyer') or p_nombre is null
    or length(btrim(p_nombre)) not between 1 and 120 or p_email is null
    or btrim(p_email) !~ '^[^[:space:]@]+@[^[:space:]@]+$' then raise invalid_parameter_value; end if;
  if exists (select 1 from public.profiles where id = p_id) then
    if exists (select 1 from public.profiles where id = p_id and email = lower(btrim(p_email))
               and full_name = btrim(p_nombre) and role = p_rol) then return; end if;
    raise insufficient_privilege;
  end if;
  insert into public.profiles(id,full_name,email,role) values (p_id,btrim(p_nombre),lower(btrim(p_email)),p_rol);
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values (actor,'registrar_perfil','profiles',p_id,jsonb_build_object('role',p_rol));
exception when foreign_key_violation then raise insufficient_privilege;
end $$;

create function private.asignar_rol(p_id uuid, p_rol text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.authorize_admin(p_id);
  previous text;
begin
  if p_rol is null or p_rol not in ('admin','distributor','buyer') then raise invalid_parameter_value; end if;
  select role into previous from public.profiles where id = p_id for update;
  if not found then raise insufficient_privilege; end if;
  if previous = p_rol then return; end if;
  update public.profiles set role = p_rol, is_active = false where id = p_id;
  if not found then raise insufficient_privilege; end if;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values (actor,'asignar_rol','profiles',p_id,jsonb_build_object('old_role',previous,'new_role',p_rol,'is_active',false));
end $$;

create function private.cambiar_actividad(p_id uuid, p_activo boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.authorize_admin(p_id);
  previous boolean;
begin
  if p_activo is null then raise invalid_parameter_value; end if;
  select is_active into previous from public.profiles where id = p_id for update;
  if not found then raise insufficient_privilege; end if;
  if previous = p_activo then return; end if;
  update public.profiles set is_active = p_activo where id = p_id;
  if not found then raise insufficient_privilege; end if;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values (actor,'cambiar_actividad','profiles',p_id,jsonb_build_object('is_active',p_activo));
end $$;

-- La creación de funciones ocurre como postgres. El cambio de propietario se
-- hace dentro de la misma transacción y no concede CREATE permanente.
alter function private.authorize_admin(uuid) owner to ct_ops;
alter function private.guard_profile() owner to ct_ops;
revoke all on function private.authorize_admin(uuid), private.guard_profile() from public, anon, authenticated, service_role;

create function public.editar_contacto(p_nombre text, p_telefono text) returns void
language sql security invoker set search_path = '' as $$
  select private.editar_contacto(p_nombre, p_telefono)
$$;
alter function private.editar_contacto(text, text) owner to ct_ops;
revoke all on function public.editar_contacto(text, text), private.editar_contacto(text, text) from public, anon, authenticated, service_role;
grant execute on function public.editar_contacto(text, text), private.editar_contacto(text, text) to authenticated;

create function public.registrar_perfil(p_id uuid, p_nombre text, p_email text, p_rol text) returns void
language sql security invoker set search_path = '' as $$
  select private.registrar_perfil(p_id, p_nombre, p_email, p_rol)
$$;
alter function private.registrar_perfil(uuid, text, text, text) owner to ct_ops;
revoke all on function public.registrar_perfil(uuid, text, text, text), private.registrar_perfil(uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.registrar_perfil(uuid, text, text, text), private.registrar_perfil(uuid, text, text, text) to authenticated;

create function public.asignar_rol(p_id uuid, p_rol text) returns void
language sql security invoker set search_path = '' as $$
  select private.asignar_rol(p_id, p_rol)
$$;
alter function private.asignar_rol(uuid, text) owner to ct_ops;
revoke all on function public.asignar_rol(uuid, text), private.asignar_rol(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.asignar_rol(uuid, text), private.asignar_rol(uuid, text) to authenticated;

create function public.cambiar_actividad(p_id uuid, p_activo boolean) returns void
language sql security invoker set search_path = '' as $$
  select private.cambiar_actividad(p_id, p_activo)
$$;
alter function private.cambiar_actividad(uuid, boolean) owner to ct_ops;
revoke all on function public.cambiar_actividad(uuid, boolean), private.cambiar_actividad(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.cambiar_actividad(uuid, boolean), private.cambiar_actividad(uuid, boolean) to authenticated;

revoke create on schema private from ct_ops;
revoke ct_ops from postgres;
commit;
