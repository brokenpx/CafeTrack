-- S02, S05, S11, S14 y S15 (parte local). Identidad, equivalencia entre RPC y firma delegada, y alta de perfiles.
-- La última sección crea el perfil 7 y no se revierte: ejecutar después de integrity.sql.
-- Las simulaciones de Auth no son Supabase. Nada de esto sustituye a S22.

select test.state() as before_state \gset

-- S02. Usuario anónimo de Auth con un token que de resto sería válido: cero filas y cero cambios.
select test.claims(1);
do $$begin perform set_config('request.jwt.claims',(auth.jwt() || jsonb_build_object('is_anonymous',true))::text,false); end$$;
set role authenticated;
select test.matrix(7, array[0,0,0,0,0,0,0,0,0,0]);
reset role;

-- S11/S14/S15. Para cada actor, la RPC pública y la firma delegada dan el mismo resultado y el mismo efecto,
-- y los errores no revelan nombres de restricciones, tablas ni esquemas internos.
create function test.equiv() returns void language plpgsql security invoker as $$
declare op text; a text; b text;
begin
  foreach op in array array[
    $q$registrar_perfil(test.id(7),'Nombre','u7@example.invalid','buyer')$q$,
    $q$registrar_perfil(test.id(999),'Nombre','u999@example.invalid','buyer')$q$,
    $q$registrar_perfil(test.id(7),'Nombre','sin-arroba','buyer')$q$,
    $q$registrar_perfil(test.id(7),'Nombre','u7@example.invalid','superadmin')$q$,
    $q$asignar_rol(test.id(8),'distributor')$q$,
    $q$asignar_rol(test.id(5),'admin')$q$,
    $q$asignar_rol(test.id(999),'buyer')$q$,
    $q$asignar_rol(test.id(1),'buyer')$q$,
    $q$asignar_rol(test.id(8),'invalido')$q$,
    $q$cambiar_actividad(test.id(8),true)$q$,
    $q$cambiar_actividad(test.id(1),false)$q$,
    $q$cambiar_actividad(test.id(999),true)$q$,
    $q$cambiar_actividad(test.id(9),null)$q$,
    $q$editar_contacto('Nombre ficticio','999')$q$,
    $q$editar_contacto('   ',null)$q$
  ] loop
    a := test.outcome('select public.'||op);
    b := test.outcome('select private.'||op);
    if a is distinct from b then raise exception 'RPC y firma delegada difieren en %: % / %', op, a, b; end if;
    if a ~* '(_fkey|_pkey|_key|_check|violates|constraint|relation|auth\.|profiles|audit_logs|permission denied)' then
      raise exception 'Mensaje con detalles internos en %: %', op, a;
    end if;
  end loop;
end $$;
grant execute on function test.equiv() to authenticated;

select test.claims(1); set role authenticated; select test.equiv();
-- Administrador: objetivo inexistente, propio y ajeno sin vínculos dan la misma denegación genérica.
select test.ok(test.outcome($c$select public.cambiar_actividad(test.id(999),true)$c$) = '42501:insufficient_privilege', 'admin: inexistente');
select test.ok(test.outcome($c$select public.cambiar_actividad(test.id(1),false)$c$) = '42501:insufficient_privilege', 'admin: sobre sí mismo');
select test.ok(test.outcome($c$select public.asignar_rol(test.id(999),'buyer')$c$) = '42501:insufficient_privilege', 'admin: rol de inexistente');
select test.ok(test.outcome($c$select public.registrar_perfil(test.id(999),'Nombre','u999@example.invalid','buyer')$c$)
  = '42501:insufficient_privilege', 'alta sin usuario de Auth');
reset role;
-- Distribuidor, comprador, inactivo, sin perfil y sesión revocada: ID ajeno e inexistente son indistinguibles.
select test.claims(2); set role authenticated; select test.equiv();
select test.ok(test.outcome($c$select public.asignar_rol(test.id(5),'buyer')$c$)
  = test.outcome($c$select public.asignar_rol(test.id(999),'buyer')$c$), 'D: ajeno = inexistente');
select test.ok(test.outcome($c$select public.cambiar_actividad(test.id(5),true)$c$)
  = test.outcome($c$select public.cambiar_actividad(test.id(999),true)$c$), 'D: ajeno = inexistente (actividad)');
reset role;
select test.claims(4); set role authenticated; select test.equiv();
select test.ok(test.outcome($c$select public.asignar_rol(test.id(5),'admin')$c$) = '42501:insufficient_privilege', 'C: denegado');
reset role;
select test.claims(6); set role authenticated; select test.equiv();
select test.ok(test.outcome($c$select public.editar_contacto('Nombre','1')$c$) = '42501:insufficient_privilege', 'inactivo: denegado');
reset role;
select test.claims(7); set role authenticated; select test.equiv();
select test.ok(test.outcome($c$select public.editar_contacto('Nombre','1')$c$) = '42501:insufficient_privilege', 'sin perfil: denegado');
reset role;
select test.claims(5,999); set role authenticated; select test.equiv();
select test.ok(test.outcome($c$select public.editar_contacto('Nombre','1')$c$) = '42501:insufficient_privilege', 'sesión inexistente: denegado');
reset role;
-- Sin sesión, sin token o anónimo, ninguna firma es ejecutable.
select test.ok(test.state() = :'before_state', 'las comparaciones no dejan efectos');
set role anon;
select test.denied($c$select public.registrar_perfil(test.id(7),'Nombre','u7@example.invalid','buyer')$c$);
select test.denied($c$select private.cambiar_actividad(test.id(8),true)$c$);
reset role;

-- S05. Alta incompleta, reintento de invitación y habilitación: sin permisos antes, sin reutilizar sesiones antiguas.
select test.claims(1); set role authenticated;
select public.registrar_perfil(test.id(7),'Perfil ficticio 7','u7@example.invalid','buyer');
select public.registrar_perfil(test.id(7),'Perfil ficticio 7','U7@Example.Invalid','buyer');   -- reintento por el mismo UUID
select test.ok(test.outcome($c$select public.registrar_perfil(test.id(7),'Perfil ficticio 7','u7@example.invalid','distributor')$c$)
  = '42501:insufficient_privilege', 'reintento con otro rol');
select test.ok(test.outcome($c$select public.registrar_perfil(test.id(7),'Otro nombre','u7@example.invalid','buyer')$c$)
  = '42501:insufficient_privilege', 'reintento con otro nombre');
reset role;
select test.ok((select count(*) = 1 from public.profiles where id = test.id(7))
  and (select count(*) = 1 from public.audit_logs where entity_id = test.id(7) and action = 'registrar_perfil')
  and (select not is_active and role = 'buyer' and email = 'u7@example.invalid' from public.profiles where id = test.id(7))
  and not exists(select from public.profiles where id = test.id(999)) and not exists(select from public.audit_logs where entity_id = test.id(999)),
  'alta única, inactiva y sin residuos');
select test.claims(7); set role authenticated;
select test.ok(private.actor_role() is null, 'perfil inactivo sin rol');
select test.matrix(7, array[0,0,0,0,0,0,0,0,0,0]);
reset role;
select test.claims(1); set role authenticated; select public.cambiar_actividad(test.id(7),true); reset role;
select test.claims(7); set role authenticated;
select test.ok(private.actor_role() is null, 'la sesión anterior a la habilitación no sirve');
reset role;
-- Una sesión nueva, posterior a la habilitación, sí obtiene el rol. La espera cubre el margen de un segundo.
delete from auth.sessions where id = test.id(107);
select pg_sleep(2.2);
insert into auth.sessions(id, user_id) values (test.id(107), test.id(7));
select test.claims(7); set role authenticated;
select test.ok(private.actor_role() = 'buyer', 'sesión nueva tras habilitar');
reset role;
