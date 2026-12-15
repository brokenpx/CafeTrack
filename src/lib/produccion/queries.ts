import "server-only";

import { isUuid } from "@/lib/auth/profile";
import { parseBalanceRow } from "@/lib/inventario/rows";
import type { createClient } from "@/lib/supabase/server";
import {
  parseAssessmentRow,
  parseLotRow,
  parseMovementRow,
  parseNameRow,
  parseProducerRow,
} from "./rows";
import type { Distributor, Lot, LotTrace, Producer } from "./types";

// Lecturas directas bajo RLS con la sesión de la persona (sin RPC y sin clave secreta). El aislamiento entre
// distribuidores lo aplica PostgreSQL: un registro ajeno es indistinguible de uno inexistente.
type Client = Awaited<ReturnType<typeof createClient>>;

export type Loaded<T> = { ok: true; data: T } | { ok: false };
export type Listing<T> = { rows: T[]; truncated: boolean };

export const LIST_LIMIT = 200;

export const PRODUCER_COLUMNS =
  "id, distributor_id, name, document_number, phone, department, province, district, locality, farm_name, latitude, longitude, archived_at, created_at";
export const LOT_COLUMNS =
  "id, code, producer_id, distributor_id, variety, harvest_date, received_at, process_type, received_weight_kg, status, notes";
export const ASSESSMENT_COLUMNS =
  "id, lot_id, assessed_by, assessed_at, moisture_percent, defect_percent, cupping_score, classification, observations";
export const MOVEMENT_COLUMNS = "id, movement_type, quantity_kg, performed_by, created_at, is_loss, reason";

const FAILED = { ok: false } as const;

// «truncated» se calcula sobre las filas recibidas, no sobre las que sobreviven al parseo: una fila mal
// formada no debe ocultar que la consulta llegó al límite.
function listing<T>(received: readonly unknown[], parse: (row: unknown) => T | null): Loaded<Listing<T>> {
  return { ok: true, data: { rows: compact(received.map(parse)), truncated: received.length >= LIST_LIMIT } };
}

function compact<T>(items: readonly (T | null)[]): T[] {
  return items.filter((item): item is T => item !== null);
}

export async function listProducers(supabase: Client): Promise<Loaded<Listing<Producer>>> {
  const { data, error } = await supabase
    .from("producers")
    .select(PRODUCER_COLUMNS)
    .order("name", { ascending: true })
    .order("id", { ascending: true })
    .limit(LIST_LIMIT);
  if (error) return FAILED;
  return listing(data ?? [], parseProducerRow);
}

// null = no existe o no es visible para esta persona (no se distingue).
export async function getProducer(supabase: Client, id: string): Promise<Loaded<Producer | null>> {
  if (!isUuid(id)) return { ok: true, data: null };
  const { data, error } = await supabase.from("producers").select(PRODUCER_COLUMNS).eq("id", id).maybeSingle();
  if (error) return FAILED;
  return { ok: true, data: parseProducerRow(data) };
}

// Distribuidores activos entre los que la administración puede asignar un productor. Un distribuidor
// solo ve su propio perfil por RLS, así que esta lista solo le sirve a la administración.
export async function listDistributors(supabase: Client): Promise<Loaded<Distributor[]>> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name")
    .eq("role", "distributor")
    .eq("is_active", true)
    .order("full_name", { ascending: true })
    .limit(LIST_LIMIT);
  if (error) return FAILED;
  return { ok: true, data: compact((data ?? []).map(parseNameRow)) };
}

export async function listLots(supabase: Client, producerId?: string): Promise<Loaded<Listing<Lot>>> {
  if (producerId !== undefined && !isUuid(producerId)) return listing([], parseLotRow);
  let query = supabase.from("coffee_lots").select(LOT_COLUMNS);
  if (producerId !== undefined) query = query.eq("producer_id", producerId);
  const { data, error } = await query
    .order("received_at", { ascending: false })
    .order("id", { ascending: true })
    .limit(LIST_LIMIT);
  if (error) return FAILED;
  return listing(data ?? [], parseLotRow);
}

// Nombres de productores o personas visibles bajo RLS. Los que no se ven simplemente no aparecen.
export async function producerNames(supabase: Client, ids: readonly string[]): Promise<Loaded<Record<string, string>>> {
  const unique = [...new Set(ids.filter(isUuid))];
  if (unique.length === 0) return { ok: true, data: {} };
  const { data, error } = await supabase.from("producers").select("id, name").in("id", unique);
  if (error) return FAILED;
  return { ok: true, data: toMap(data ?? []) };
}

export async function personNames(supabase: Client, ids: readonly string[]): Promise<Loaded<Record<string, string>>> {
  const unique = [...new Set(ids.filter(isUuid))];
  if (unique.length === 0) return { ok: true, data: {} };
  const { data, error } = await supabase.from("profiles").select("id, full_name").in("id", unique);
  if (error) return FAILED;
  return { ok: true, data: toMap(data ?? []) };
}

function toMap(rows: readonly unknown[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const row of rows) {
    const parsed = parseNameRow(row);
    if (parsed) map[parsed.id] = parsed.name;
  }
  return map;
}

// Trazabilidad del lote: origen, responsable, evaluaciones y movimientos. Si cualquier lectura falla, falla
// toda la vista: un historial incompleto no debe parecer un historial vacío.
export async function getLotTrace(supabase: Client, id: string): Promise<Loaded<LotTrace | null>> {
  if (!isUuid(id)) return { ok: true, data: null };
  const found = await supabase.from("coffee_lots").select(LOT_COLUMNS).eq("id", id).maybeSingle();
  if (found.error) return FAILED;
  const lot = parseLotRow(found.data);
  if (!lot) return { ok: true, data: null };

  const [producer, assessmentRows, movementRows, balanceRows] = await Promise.all([
    getProducer(supabase, lot.producerId),
    supabase
      .from("quality_assessments")
      .select(ASSESSMENT_COLUMNS)
      .eq("lot_id", lot.id)
      .order("assessed_at", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(LIST_LIMIT),
    supabase
      .from("inventory_movements")
      .select(MOVEMENT_COLUMNS)
      .eq("lot_id", lot.id)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(LIST_LIMIT),
    // Los saldos los calcula la base (fase 4): la aplicación nunca los recalcula desde las filas.
    supabase.rpc("saldos_inventario", { p_lote: lot.id }),
  ]);
  if (!producer.ok || assessmentRows.error || movementRows.error || balanceRows.error) return FAILED;

  const assessments = compact((assessmentRows.data ?? []).map(parseAssessmentRow));
  const movements = compact((movementRows.data ?? []).map(parseMovementRow));
  const balance = parseBalanceRow(Array.isArray(balanceRows.data) ? balanceRows.data[0] : null);
  const people = await personNames(supabase, [
    lot.distributorId,
    ...assessments.map((item) => item.assessedBy),
    ...movements.map((item) => item.performedBy),
  ]);
  if (!people.ok) return FAILED;

  return {
    ok: true,
    data: {
      lot,
      producer: producer.data,
      distributorName: people.data[lot.distributorId] ?? null,
      assessments,
      movements,
      movementsTruncated: (movementRows.data ?? []).length >= LIST_LIMIT,
      balance,
      people: people.data,
    },
  };
}
