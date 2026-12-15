import "server-only";

import type { createClient } from "@/lib/supabase/server";
import { LIST_LIMIT, type Listing, type Loaded } from "@/lib/produccion/queries";
import { parseBalanceRow } from "./rows";
import type { Balance } from "./types";

// Saldos de todos los lotes visibles para la persona. La base los calcula (`saldos_inventario`, SECURITY
// INVOKER) y RLS limita las filas: un distribuidor solo recibe los suyos y un comprador ninguno. Un error de
// lectura se distingue de una lista vacía, y «truncated» se calcula sobre las filas recibidas.
type Client = Awaited<ReturnType<typeof createClient>>;

export async function listBalances(supabase: Client): Promise<Loaded<Listing<Balance>>> {
  const { data, error } = await supabase.rpc("saldos_inventario").limit(LIST_LIMIT);
  if (error) return { ok: false };
  const received: unknown[] = Array.isArray(data) ? data : [];
  const rows = received.map(parseBalanceRow).filter((item): item is Balance => item !== null);
  return { ok: true, data: { rows, truncated: received.length >= LIST_LIMIT } };
}
