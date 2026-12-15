-- S01, S15 y S16 (parte local). Inventarios exactos de la superficie publicada y de los privilegios.
-- Cualquier objeto, política, sobrecarga o privilegio nuevo hace fallar la prueba hasta revisarlo.
-- La comprobación por HTTP (Exposed schemas, Accept-Profile) requiere la Data API alojada: S22/S23 siguen pendientes.

-- Funciones: esquema, firma, propietario, modo de seguridad y search_path fijo.
with actual(k) as (
  select n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||pg_get_userbyid(p.proowner)
    ||' definer='||p.prosecdef||' fijo='||coalesce(p.proconfig = array['search_path=""'], false)
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private')
), expected(k) as (select * from unnest(array[
  'private.actor_role() ct_identity definer=true fijo=true',
  'private.aplicar_ajuste(p_clave uuid, p_lote uuid, p_tipo text, p_perdida boolean, p_cantidad text, p_motivo text, p_accion text) ct_ops definer=false fijo=true',
  'private.ajustar_inventario(p_clave uuid, p_lote uuid, p_sentido text, p_cantidad text, p_motivo text) ct_ops definer=true fijo=true',
  'private.archivar_productor(p_id uuid, p_archivar boolean) ct_ops definer=true fijo=true',
  'private.asignar_rol(p_id uuid, p_rol text) ct_ops definer=true fijo=true',
  'private.authorize_admin(target uuid) ct_ops definer=false fijo=true',
  'private.cambiar_actividad(p_id uuid, p_activo boolean) ct_ops definer=true fijo=true',
  'private.check_payment() ct_ops definer=false fijo=true',
  'private.clean_text(p text, p_max integer, p_required boolean, p_multiline boolean) ct_ops definer=false fijo=true',
  'private.crear_productor(p_clave uuid, p_distribuidor uuid, p_nombre text, p_documento text, p_telefono text, p_departamento text, p_provincia text, p_distrito text, p_localidad text, p_finca text, p_latitud text, p_longitud text) ct_ops definer=true fijo=true',
  'private.editar_contacto(p_nombre text, p_telefono text) ct_ops definer=true fijo=true',
  'private.editar_productor(p_id uuid, p_nombre text, p_documento text, p_telefono text, p_departamento text, p_provincia text, p_distrito text, p_localidad text, p_finca text, p_latitud text, p_longitud text) ct_ops definer=true fijo=true',
  'private.evaluar_lote(p_clave uuid, p_lote uuid, p_humedad text, p_defectos text, p_puntaje text, p_clasificacion text, p_observaciones text) ct_ops definer=true fijo=true',
  'private.guard_lot() ct_ops definer=false fijo=true',
  'private.guard_producer() ct_ops definer=false fijo=true',
  'private.guard_profile() ct_ops definer=false fijo=true',
  'private.guard_stock() ct_ops definer=false fijo=true',
  'private.new_lot_code(p_day date) ct_ops definer=false fijo=true',
  'private.operator_id() ct_ops definer=false fijo=true',
  'private.parse_decimal(p text, p_int_digits integer, p_scale integer, p_required boolean, p_signed boolean) ct_ops definer=false fijo=true',
  'private.recibir_lote(p_clave uuid, p_productor uuid, p_variedad text, p_proceso text, p_cosecha date, p_recibido_en timestamp with time zone, p_peso text, p_notas text) ct_ops definer=true fijo=true',
  'private.registrar_merma(p_clave uuid, p_lote uuid, p_cantidad text, p_motivo text) ct_ops definer=true fijo=true',
  'private.registrar_perfil(p_id uuid, p_nombre text, p_email text, p_rol text) ct_ops definer=true fijo=true',
  'private.saldos(p_lote uuid) ct_ops definer=false fijo=true',
  'private.session_actor_id() postgres definer=true fijo=true',
  'private.touch_updated_at() postgres definer=false fijo=true',
  'public.ajustar_inventario(p_clave uuid, p_lote uuid, p_sentido text, p_cantidad text, p_motivo text) postgres definer=false fijo=true',
  'public.archivar_productor(p_id uuid, p_archivar boolean) postgres definer=false fijo=true',
  'public.asignar_rol(p_id uuid, p_rol text) postgres definer=false fijo=true',
  'public.cambiar_actividad(p_id uuid, p_activo boolean) postgres definer=false fijo=true',
  'public.crear_productor(p_clave uuid, p_distribuidor uuid, p_nombre text, p_documento text, p_telefono text, p_departamento text, p_provincia text, p_distrito text, p_localidad text, p_finca text, p_latitud text, p_longitud text) postgres definer=false fijo=true',
  'public.editar_contacto(p_nombre text, p_telefono text) postgres definer=false fijo=true',
  'public.editar_productor(p_id uuid, p_nombre text, p_documento text, p_telefono text, p_departamento text, p_provincia text, p_distrito text, p_localidad text, p_finca text, p_latitud text, p_longitud text) postgres definer=false fijo=true',
  'public.evaluar_lote(p_clave uuid, p_lote uuid, p_humedad text, p_defectos text, p_puntaje text, p_clasificacion text, p_observaciones text) postgres definer=false fijo=true',
  'public.recibir_lote(p_clave uuid, p_productor uuid, p_variedad text, p_proceso text, p_cosecha date, p_recibido_en timestamp with time zone, p_peso text, p_notas text) postgres definer=false fijo=true',
  'public.registrar_merma(p_clave uuid, p_lote uuid, p_cantidad text, p_motivo text) postgres definer=false fijo=true',
  'public.registrar_perfil(p_id uuid, p_nombre text, p_email text, p_rol text) postgres definer=false fijo=true',
  'public.saldos_inventario(p_lote uuid) postgres definer=false fijo=true'
]))
select test.ok(not exists(select k from actual except select k from expected)
  and not exists(select k from expected except select k from actual), 'inventario exacto de funciones');

-- Quién puede ejecutar cada firma, sin contar al propietario. PUBLIC aparece como tal.
with actual(k) as (
  select n.nspname||'.'||p.proname||' <- '||coalesce((
    select string_agg(r, ',' order by r) from (
      select case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end r
      from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where a.grantee <> p.proowner and a.privilege_type = 'EXECUTE') s), '')
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private')
), expected(k) as (select * from unnest(array[
  'private.actor_role <- authenticated,ct_ops',
  'private.aplicar_ajuste <- ',
  'private.ajustar_inventario <- authenticated',
  'private.archivar_productor <- authenticated',
  'private.asignar_rol <- authenticated',
  'private.authorize_admin <- ',
  'private.cambiar_actividad <- authenticated',
  'private.check_payment <- ',
  'private.clean_text <- ',
  'private.crear_productor <- authenticated',
  'private.editar_contacto <- authenticated',
  'private.editar_productor <- authenticated',
  'private.evaluar_lote <- authenticated',
  'private.guard_lot <- ',
  'private.guard_producer <- ',
  'private.guard_profile <- ',
  'private.guard_stock <- ',
  'private.new_lot_code <- ',
  'private.operator_id <- ',
  'private.parse_decimal <- ',
  'private.recibir_lote <- authenticated',
  'private.registrar_merma <- authenticated',
  'private.registrar_perfil <- authenticated',
  'private.saldos <- authenticated',
  'private.session_actor_id <- ct_identity,ct_ops',  -- solo el clúster desechable abre esta firma (fixtures.sql)
  'private.touch_updated_at <- ',
  'public.ajustar_inventario <- authenticated',
  'public.archivar_productor <- authenticated',
  'public.asignar_rol <- authenticated',
  'public.cambiar_actividad <- authenticated',
  'public.crear_productor <- authenticated',
  'public.editar_contacto <- authenticated',
  'public.editar_productor <- authenticated',
  'public.evaluar_lote <- authenticated',
  'public.recibir_lote <- authenticated',
  'public.registrar_merma <- authenticated',
  'public.registrar_perfil <- authenticated',
  'public.saldos_inventario <- authenticated'
]))
select test.ok(not exists(select k from actual except select k from expected)
  and not exists(select k from expected except select k from actual), 'ejecución exacta por firma');

-- Políticas: nombre, orden, roles destinatarios y carácter permisivo. Sin políticas ALL ni dirigidas a PUBLIC.
with actual(k) as (
  select tablename||' '||policyname||' '||cmd||' '||roles::text||' '||permissive
  from pg_policies where schemaname='public'
), expected(k) as (select s||' PERMISSIVE' from unnest(array[
  'audit_logs audit_action INSERT {ct_ops}','audit_logs read_authenticated SELECT {authenticated}',
  'audit_logs read_ct_ops SELECT {ct_ops}','coffee_lots add_coffee_lots INSERT {ct_ops}',
  'coffee_lots change_coffee_lots UPDATE {ct_ops}','coffee_lots read_authenticated SELECT {authenticated}',
  'coffee_lots read_ct_ops SELECT {ct_ops}','inventory_movements add_movement INSERT {ct_ops}',
  'inventory_movements read_authenticated SELECT {authenticated}','inventory_movements read_ct_ops SELECT {ct_ops}',
  'order_items add_item INSERT {ct_ops}','order_items read_authenticated SELECT {authenticated}',
  'order_items read_ct_ops SELECT {ct_ops}','order_status_history add_history INSERT {ct_ops}',
  'order_status_history read_authenticated SELECT {authenticated}','order_status_history read_ct_ops SELECT {ct_ops}',
  'orders add_order INSERT {ct_ops}','orders order_transition UPDATE {ct_ops}',
  'orders read_authenticated SELECT {authenticated}','orders read_ct_ops SELECT {ct_ops}',
  'payments add_payment INSERT {ct_ops}','payments read_authenticated SELECT {authenticated}',
  'payments read_ct_ops SELECT {ct_ops}','producers add_producers INSERT {ct_ops}',
  'producers change_producers UPDATE {ct_ops}','producers read_authenticated SELECT {authenticated}',
  'producers read_ct_ops SELECT {ct_ops}','profiles identity_self SELECT {ct_identity}',
  'profiles profile_change UPDATE {ct_ops}','profiles profile_registration INSERT {ct_ops}',
  'profiles read_authenticated SELECT {authenticated}','profiles read_ct_ops SELECT {ct_ops}',
  'quality_assessments assess INSERT {ct_ops}','quality_assessments read_authenticated SELECT {authenticated}',
  'quality_assessments read_ct_ops SELECT {ct_ops}'
]) s)
select test.ok(not exists(select k from actual except select k from expected)
  and not exists(select k from expected except select k from actual), 'políticas exactas');

-- Sin vistas, vistas materializadas, tablas foráneas ni secuencias en los esquemas de la aplicación.
select test.ok(not exists(select from pg_class c where c.relnamespace in ('public'::regnamespace,'private'::regnamespace)
  and c.relkind not in ('r','i','t')), 'sin vistas ni secuencias');
select test.ok(not exists(select from pg_class c where c.relnamespace in ('public'::regnamespace,'private'::regnamespace)
  and c.relkind = 'r' and c.relname not in ('profiles','producers','coffee_lots','quality_assessments','orders',
    'order_items','inventory_movements','payments','order_status_history','audit_logs')), 'solo las diez tablas');
-- Propiedad: las tablas son del propietario de despliegue. Los roles técnicos solo poseen funciones.
select test.ok(not exists(select from pg_class c where c.relnamespace in ('public'::regnamespace,'private'::regnamespace)
  and pg_get_userbyid(c.relowner) <> 'postgres'), 'propietario de las tablas');
select test.ok(not exists(select from pg_class where pg_get_userbyid(relowner) in ('ct_ops','ct_identity'))
  and not exists(select from pg_namespace where pg_get_userbyid(nspowner) in ('ct_ops','ct_identity','authenticated','anon')),
  'los roles técnicos no poseen tablas ni esquemas');

-- Membresías: ninguna que involucre a los roles técnicos; fuera de roles predefinidos solo las de Auth.
select test.ok(not exists(select from pg_auth_members m where pg_get_userbyid(m.roleid) in ('ct_ops','ct_identity')
    or pg_get_userbyid(m.member) in ('ct_ops','ct_identity'))
  and not exists(select from pg_auth_members m where pg_get_userbyid(m.roleid) not like 'pg\_%'
    and (pg_get_userbyid(m.roleid), pg_get_userbyid(m.member)) not in (('anon','authenticator'),('authenticated','authenticator'))),
  'membresías exactas');
select test.ok(not exists(select from pg_roles r where r.rolname in ('anon','authenticated','service_role')
  and (r.rolcanlogin or r.rolsuper or r.rolcreaterole or r.rolcreatedb)), 'roles de la API sin atributos peligrosos');

-- Esquemas: private solo con uso para los roles previstos (7.1 y 7.5). Nadie crea objetos.
select test.ok(
  not has_schema_privilege('anon','private','usage') and not has_schema_privilege('service_role','private','usage')
  and has_schema_privilege('authenticated','private','usage')
  and has_schema_privilege('ct_identity','private','usage') and has_schema_privilege('ct_ops','private','usage')
  and not exists(select from unnest(array['anon','authenticated','service_role','ct_identity','ct_ops']) r
    where has_schema_privilege(r,'private','create') or has_schema_privilege(r,'public','create'))
  and not (select coalesce(bool_or(a.grantee = 0), false) from pg_namespace n, aclexplode(n.nspacl) a
    where n.nspname = 'private'), 'privilegios de esquema');

-- Privilegios de objetos futuros: lo que cree el propietario de despliegue no hereda permisos de la API.
begin;
create table public.cafetrack_sonda(id int);
create function public.cafetrack_sonda_fn() returns int language sql as 'select 1';
create function private.cafetrack_sonda_fn() returns int language sql as 'select 1';
select test.ok(not exists(select from unnest(array['anon','authenticated','service_role','ct_identity','ct_ops']) r
    where has_table_privilege(r,'public.cafetrack_sonda','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')), 'tablas futuras sin privilegios');
select test.ok(not exists(select from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.proname = 'cafetrack_sonda_fn' and a.grantee <> p.proowner), 'funciones futuras sin ejecución');
rollback;
select test.ok(not exists(select from pg_proc where proname = 'cafetrack_sonda_fn')
  and to_regclass('public.cafetrack_sonda') is null, 'la sonda no persiste');
