-- Fase 4. Inventario: saldos, ajustes y mermas (docs/fase-4-diseno.md).
-- No edita migraciones previas. Solo concede a ct_ops lo que estas operaciones necesitan, por columna y sin
-- DELETE. authenticated sigue sin escribir: solo ejecuta las firmas publicadas. Reservas, liberaciones y
-- despachos no se publican aquí (fase 5): ct_ops sigue sin order_id ni reservation_id, así que por los CHECK
-- del esquema solo puede insertar entry, adjustment_in y adjustment_out.
begin;
grant ct_ops to postgres;
grant create on schema private to ct_ops;

-- Libro: motivo y marca de merma, necesarios para registrar y reconocer un reintento de ajuste.
grant select(is_loss, reason) on public.inventory_movements to ct_ops;
grant insert(is_loss, reason) on public.inventory_movements to ct_ops;
-- Único privilegio de escritura sobre coffee_lots: PostgreSQL exige algún UPDATE para cualquier FOR UPDATE
-- (docs/fase-4-diseno.md, 3). El disparador touch sobrescribe updated_at, así que no abre ninguna escritura
-- de negocio. Sirve para serializar ajustes y, en la fase 5, reservas con el protocolo de 5.1.
grant update(updated_at) on public.coffee_lots to ct_ops;

-- Fuente única de saldos (5.1). Corre con los permisos de quien llama: RLS limita las filas visibles.
create function private.saldos(p_lote uuid default null)
returns table(lote_id uuid, fisico numeric, reservado numeric, disponible numeric, vendido numeric, merma numeric)
language sql stable security invoker set search_path = '' as $$
  select t.lot_id,
         t.entrada + t.ajuste_in - t.ajuste_out - t.despacho,
         t.reserva - t.liberacion - t.despacho,
         (t.entrada + t.ajuste_in - t.ajuste_out - t.despacho) - (t.reserva - t.liberacion - t.despacho),
         t.despacho,
         t.perdida
  from (
    select m.lot_id,
      coalesce(sum(m.quantity_kg) filter (where m.movement_type = 'entry'), 0.000) as entrada,
      coalesce(sum(m.quantity_kg) filter (where m.movement_type = 'adjustment_in'), 0.000) as ajuste_in,
      coalesce(sum(m.quantity_kg) filter (where m.movement_type = 'adjustment_out'), 0.000) as ajuste_out,
      coalesce(sum(m.quantity_kg) filter (where m.movement_type = 'reservation'), 0.000) as reserva,
      coalesce(sum(m.quantity_kg) filter (where m.movement_type = 'release'), 0.000) as liberacion,
      coalesce(sum(m.quantity_kg) filter (where m.movement_type = 'dispatch'), 0.000) as despacho,
      coalesce(sum(m.quantity_kg) filter (where m.movement_type = 'adjustment_out' and m.is_loss), 0.000) as perdida
    from public.inventory_movements m
    where p_lote is null or m.lot_id = p_lote
    group by m.lot_id
  ) t
$$;

-- Defensa en profundidad, independiente de las funciones: con el lote bloqueado, cualquier inserción deja
-- 0 <= reservado <= físico <= 999 999 999.999. Falla cerrado si el lote no es visible o no tiene saldo.
create function private.guard_stock() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare b record;
begin
  perform 1 from public.coffee_lots where id = new.lot_id for update;
  if not found then raise insufficient_privilege; end if;
  -- Sentencia posterior al bloqueo: en READ COMMITTED ve lo que confirmaron las transacciones que esperó.
  select * into b from private.saldos(new.lot_id);
  if not found or b.reservado < 0 or b.reservado > b.fisico or b.fisico > 999999999.999 then
    raise exception using errcode = '55000', message = 'STOCK_INCOHERENTE';
  end if;
  return null;
end $$;
create trigger guard_stock after insert on public.inventory_movements
  for each row execute function private.guard_stock();

-- Auxiliar común de ajuste y merma. Sin EXECUTE para nadie: solo lo llaman las dos operaciones publicadas.
create function private.aplicar_ajuste(p_clave uuid, p_lote uuid, p_tipo text, p_perdida boolean,
  p_cantidad text, p_motivo text, p_accion text) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := private.operator_id();
  v_qty numeric;
  v_reason text;
  rec record;
  b record;
  new_id uuid;
begin
  -- Solo el administrador ajusta (REQUISITOS 5). El resto de las comprobaciones va después.
  if private.actor_role() is distinct from 'admin' then raise insufficient_privilege; end if;
  v_qty := private.parse_decimal(p_cantidad, 9, 3, true);
  v_reason := private.clean_text(p_motivo, 500, true);
  if p_clave is null or p_lote is null or v_qty <= 0 or p_tipo is null
     or p_tipo not in ('adjustment_in', 'adjustment_out') or p_perdida is null
     or (p_perdida and p_tipo <> 'adjustment_out') then
    raise invalid_parameter_value;
  end if;

  -- Un mismo reintento espera al primero; después lo reconoce por su clave sin intentar escribir.
  perform pg_advisory_xact_lock(183004, hashtext(actor::text || ':' || p_clave::text));
  select m.id, m.lot_id, m.movement_type, m.quantity_kg, m.is_loss, m.reason into rec
    from public.inventory_movements m where m.performed_by = actor and m.idempotency_key = p_clave;
  if found then
    if (rec.lot_id, rec.movement_type, rec.quantity_kg, rec.is_loss, rec.reason)
       is not distinct from (p_lote, p_tipo, v_qty, p_perdida, v_reason) then
      return rec.id;
    end if;
    raise exception using errcode = '23505', message = 'IDEMPOTENCIA_CONFLICTO';
  end if;

  -- Bloqueo del lote (5.1, punto 2) y, en una sentencia posterior, relectura de los saldos.
  perform 1 from public.coffee_lots where id = p_lote for update;
  if not found then raise insufficient_privilege; end if;
  select * into b from private.saldos(p_lote);
  if not found then raise insufficient_privilege; end if;
  if p_tipo = 'adjustment_out' and v_qty > b.disponible then
    raise exception using errcode = '55000', message = 'STOCK_INSUFICIENTE';
  end if;
  if p_tipo = 'adjustment_in' and b.fisico + v_qty > 999999999.999 then
    raise exception using errcode = '55000', message = 'STOCK_EXCEDIDO';
  end if;

  insert into public.inventory_movements(lot_id, movement_type, quantity_kg, performed_by, is_loss, reason, idempotency_key)
    values (p_lote, p_tipo, v_qty, actor, p_perdida, v_reason, p_clave)
    returning id into new_id;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, metadata)
    values (actor, p_accion, 'inventory_movements', new_id,
      jsonb_build_object('lot_id', p_lote, 'movement_type', p_tipo, 'is_loss', p_perdida));
  return new_id;
end $$;

create function private.ajustar_inventario(p_clave uuid, p_lote uuid, p_sentido text, p_cantidad text,
  p_motivo text) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if p_sentido is null or p_sentido not in ('entrada', 'salida') then raise invalid_parameter_value; end if;
  return private.aplicar_ajuste(p_clave, p_lote,
    case p_sentido when 'entrada' then 'adjustment_in' else 'adjustment_out' end,
    false, p_cantidad, p_motivo, 'ajustar_inventario');
end $$;

create function private.registrar_merma(p_clave uuid, p_lote uuid, p_cantidad text, p_motivo text) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  return private.aplicar_ajuste(p_clave, p_lote, 'adjustment_out', true, p_cantidad, p_motivo, 'registrar_merma');
end $$;

-- Las funciones se crean como postgres y pasan a ct_ops dentro de la misma transacción.
alter function private.saldos(uuid) owner to ct_ops;
alter function private.guard_stock() owner to ct_ops;
alter function private.aplicar_ajuste(uuid, uuid, text, boolean, text, text, text) owner to ct_ops;
alter function private.ajustar_inventario(uuid, uuid, text, text, text) owner to ct_ops;
alter function private.registrar_merma(uuid, uuid, text, text) owner to ct_ops;

create function public.ajustar_inventario(p_clave uuid, p_lote uuid, p_sentido text, p_cantidad text,
  p_motivo text) returns uuid
language sql security invoker set search_path = '' as $$
  select private.ajustar_inventario(p_clave, p_lote, p_sentido, p_cantidad, p_motivo)
$$;
create function public.registrar_merma(p_clave uuid, p_lote uuid, p_cantidad text, p_motivo text) returns uuid
language sql security invoker set search_path = '' as $$
  select private.registrar_merma(p_clave, p_lote, p_cantidad, p_motivo)
$$;
-- Lectura bajo RLS con los permisos de quien llama: no es DEFINER, así un distribuidor no ve saldos ajenos.
create function public.saldos_inventario(p_lote uuid default null)
returns table(lote_id uuid, codigo text, estado text, fisico numeric, reservado numeric, disponible numeric,
  vendido numeric, merma numeric)
language sql stable security invoker set search_path = '' as $$
  select l.id, l.code, l.status, s.fisico, s.reservado, s.disponible, s.vendido, s.merma
  from private.saldos(p_lote) s join public.coffee_lots l on l.id = s.lote_id
  order by l.code, l.id
$$;

revoke all on function
  private.saldos(uuid), private.guard_stock(), private.aplicar_ajuste(uuid, uuid, text, boolean, text, text, text),
  private.ajustar_inventario(uuid, uuid, text, text, text), private.registrar_merma(uuid, uuid, text, text),
  public.ajustar_inventario(uuid, uuid, text, text, text), public.registrar_merma(uuid, uuid, text, text),
  public.saldos_inventario(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  private.saldos(uuid),
  private.ajustar_inventario(uuid, uuid, text, text, text), private.registrar_merma(uuid, uuid, text, text),
  public.ajustar_inventario(uuid, uuid, text, text, text), public.registrar_merma(uuid, uuid, text, text),
  public.saldos_inventario(uuid)
  to authenticated;

revoke create on schema private from ct_ops;
revoke ct_ops from postgres;
commit;
