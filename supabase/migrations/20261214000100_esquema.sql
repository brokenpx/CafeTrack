-- Fase 2. Ejecutar como postgres en un proyecto dedicado y vacío.
begin;

create role ct_identity nologin noinherit nosuperuser nobypassrls nocreaterole nocreatedb;
create role ct_ops nologin noinherit nosuperuser nobypassrls nocreaterole nocreatedb;
create schema private authorization postgres;
revoke all on schema private from public, anon, authenticated, service_role;
revoke create on schema public from public, anon, authenticated, service_role;
grant usage on schema public, private to authenticated, ct_identity, ct_ops;
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict on update restrict,
  full_name text not null check (full_name = btrim(full_name) and full_name <> ''),
  email text not null check (email = lower(btrim(email)) and email <> ''),
  phone text check (phone = btrim(phone) and phone <> ''),
  role text not null check (role in ('admin','distributor','buyer')),
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.producers (
  id uuid primary key default gen_random_uuid(),
  distributor_id uuid not null references public.profiles on delete restrict on update restrict,
  created_by uuid not null references public.profiles on delete restrict on update restrict,
  name text not null check (name = btrim(name) and name <> ''),
  document_number text,
  phone text,
  department text not null check (department = btrim(department) and department <> ''),
  province text not null check (province = btrim(province) and province <> ''),
  district text not null check (district = btrim(district) and district <> ''),
  locality text not null check (locality = btrim(locality) and locality <> ''),
  farm_name text,
  latitude numeric(9,6) check (latitude between -90 and 90),
  longitude numeric(9,6) check (longitude between -180 and 180),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((latitude is null) = (longitude is null)),
  unique (id, distributor_id)
);

create table public.coffee_lots (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(btrim(code)) and code <> ''),
  producer_id uuid not null,
  distributor_id uuid not null references public.profiles on delete restrict on update restrict,
  variety text not null check (variety = btrim(variety) and variety <> ''),
  harvest_date date,
  received_at timestamptz not null,
  process_type text not null check (process_type in ('washed','natural','honey')),
  received_weight_kg numeric(12,3) not null check (received_weight_kg > 0 and received_weight_kg <> 'NaN'),
  status text not null default 'activo' check (status in ('activo','archivado')),
  price_per_kg numeric(14,2) check (price_per_kg > 0 and price_per_kg <> 'NaN'),
  is_published boolean not null default false,
  published_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (harvest_date <= (received_at at time zone 'America/Lima')::date),
  check (not is_published or (status = 'activo' and price_per_kg is not null and published_at is not null)),
  foreign key (producer_id, distributor_id) references public.producers(id, distributor_id)
    on delete restrict on update restrict,
  unique (id, distributor_id)
);

create table public.quality_assessments (
  id uuid primary key default gen_random_uuid(),
  lot_id uuid not null references public.coffee_lots on delete restrict on update restrict,
  assessed_by uuid not null references public.profiles on delete restrict on update restrict,
  assessed_at timestamptz not null default now(),
  moisture_percent numeric(5,2) check (moisture_percent between 0 and 100),
  defect_percent numeric(5,2) check (defect_percent between 0 and 100),
  cupping_score numeric(5,2) check (cupping_score between 0 and 100),
  classification text,
  observations text,
  created_at timestamptz not null default now(),
  check (num_nonnulls(moisture_percent, defect_percent, cupping_score,
    nullif(btrim(classification),''), nullif(btrim(observations),'')) > 0)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references public.profiles on delete restrict on update restrict,
  distributor_id uuid not null references public.profiles on delete restrict on update restrict,
  status text not null default 'pendiente' check (status in ('pendiente','confirmado','en_despacho','entregado','cancelado')),
  currency text not null default 'PEN' check (currency = 'PEN'),
  total_amount numeric(14,2) not null check (total_amount > 0 and total_amount <> 'NaN'),
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (buyer_id <> distributor_id),
  unique (buyer_id, idempotency_key),
  unique (id, distributor_id)
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  lot_id uuid not null,
  distributor_id uuid not null,
  quantity_kg numeric(12,3) not null check (quantity_kg > 0 and quantity_kg <> 'NaN'),
  price_per_kg numeric(14,2) not null check (price_per_kg > 0 and price_per_kg <> 'NaN'),
  subtotal numeric(14,2) generated always as (round(quantity_kg * price_per_kg, 2)) stored check (subtotal > 0),
  created_at timestamptz not null default now(),
  foreign key (order_id, distributor_id) references public.orders(id, distributor_id) on delete restrict on update restrict,
  foreign key (lot_id, distributor_id) references public.coffee_lots(id, distributor_id) on delete restrict on update restrict,
  unique (order_id, lot_id),
  unique (order_id, lot_id, quantity_kg)
);

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  lot_id uuid not null references public.coffee_lots on delete restrict on update restrict,
  order_id uuid,
  movement_type text not null check (movement_type in ('entry','reservation','release','dispatch','adjustment_in','adjustment_out')),
  reservation_id uuid,
  reservation_key uuid generated always as (case when movement_type = 'reservation' then id end) stored,
  quantity_kg numeric(12,3) not null check (quantity_kg > 0 and quantity_kg <> 'NaN'),
  performed_by uuid not null references public.profiles on delete restrict on update restrict,
  is_loss boolean not null default false,
  reason text,
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  check ((movement_type in ('reservation','release','dispatch')) = (order_id is not null)),
  check ((movement_type in ('release','dispatch')) = (reservation_id is not null)),
  check (reservation_id is null or reservation_id <> id),
  check (not is_loss or movement_type = 'adjustment_out'),
  check (movement_type not in ('adjustment_in','adjustment_out') or reason ~ '[^[:space:]]' and reason is not null),
  unique (reservation_key, order_id, lot_id, quantity_kg),
  foreign key (order_id, lot_id, quantity_kg) references public.order_items(order_id, lot_id, quantity_kg)
    match simple on delete restrict on update restrict,
  foreign key (reservation_id, order_id, lot_id, quantity_kg)
    references public.inventory_movements(reservation_key, order_id, lot_id, quantity_kg)
    match simple on delete restrict on update restrict
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete restrict on update restrict,
  original_payment_id uuid,
  event_type text not null check (event_type in ('registro','confirmacion','anulacion','devolucion_parcial','devolucion_total')),
  amount numeric(14,2) not null check (amount > 0 and amount <> 'NaN'),
  method text not null check (method in ('efectivo','transferencia','otro')),
  paid_at timestamptz,
  recorded_by uuid not null references public.profiles on delete restrict on update restrict,
  reference text,
  reason text,
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  check ((event_type = 'registro') = (original_payment_id is null)),
  check (original_payment_id is null or original_payment_id <> id),
  check ((event_type in ('confirmacion','devolucion_total','devolucion_parcial')) = (paid_at is not null)),
  check (event_type in ('registro','confirmacion') or reason is not null and reason ~ '[^[:space:]]'),
  unique (order_id, id),
  unique (order_id, idempotency_key),
  foreign key (order_id, original_payment_id) references public.payments(order_id, id)
    on delete restrict on update restrict
);

create table public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete restrict on update restrict,
  previous_status text,
  new_status text not null,
  changed_by uuid not null references public.profiles on delete restrict on update restrict,
  idempotency_key uuid not null,
  note text,
  created_at timestamptz not null default now(),
  check (case when previous_status is null then new_status = 'pendiente'
    when previous_status = 'pendiente' then new_status in ('confirmado','cancelado')
    when previous_status = 'confirmado' then new_status in ('en_despacho','cancelado')
    when previous_status = 'en_despacho' then new_status = 'entregado' else false end),
  check (new_status <> 'cancelado' or note is not null and note ~ '[^[:space:]]'),
  unique (order_id, idempotency_key),
  unique (order_id, new_status)
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles on delete restrict on update restrict,
  action text not null check (action = btrim(action) and action <> ''),
  entity_type text not null check (entity_type in ('profiles','producers','coffee_lots','quality_assessments',
    'orders','order_items','inventory_movements','payments','order_status_history')),
  entity_id uuid not null,
  metadata jsonb not null default '{}' check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  check ((actor_id is null) = (action = 'alta_inicial'))
);

create index producer_owner on public.producers(distributor_id, name);
create index lot_owner on public.coffee_lots(distributor_id, received_at desc);
create index lot_origin on public.coffee_lots(producer_id, distributor_id);
create index lot_offer on public.coffee_lots(published_at desc, id) where is_published and status = 'activo';
create index quality_latest on public.quality_assessments(lot_id, assessed_at desc, created_at desc, id);
create index order_buyer on public.orders(buyer_id, created_at desc);
create index order_seller on public.orders(distributor_id, created_at desc);
create index item_trace on public.order_items(lot_id, order_id);
create index movement_history on public.inventory_movements(lot_id, created_at, id);
create unique index one_entry on public.inventory_movements(lot_id) where movement_type = 'entry';
create unique index one_reservation on public.inventory_movements(order_id, lot_id) where movement_type = 'reservation';
create unique index one_closure on public.inventory_movements(reservation_id) where reservation_id is not null;
create unique index movement_request on public.inventory_movements(performed_by, idempotency_key) where order_id is null;
create index payment_history on public.payments(order_id, created_at, id);
create index payment_parent on public.payments(order_id, original_payment_id);
create unique index one_decision on public.payments(original_payment_id) where event_type in ('confirmacion','anulacion');
create unique index one_final_refund on public.payments(original_payment_id) where event_type = 'devolucion_total';
create index audit_entity on public.audit_logs(entity_type, entity_id, created_at desc);
create index audit_actor on public.audit_logs(actor_id, created_at desc);

-- Sin permisos de aplicación mientras se instala el resto de las políticas.
do $$
declare t text;
begin
  foreach t in array array['profiles','producers','coffee_lots','quality_assessments','orders',
    'order_items','inventory_movements','payments','order_status_history','audit_logs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;

create function private.touch_updated_at() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
revoke all on function private.touch_updated_at() from public, anon, authenticated, service_role;
create trigger touch before update on public.profiles for each row execute function private.touch_updated_at();
create trigger touch before update on public.producers for each row execute function private.touch_updated_at();
create trigger touch before update on public.coffee_lots for each row execute function private.touch_updated_at();
create trigger touch before update on public.orders for each row execute function private.touch_updated_at();

commit;
