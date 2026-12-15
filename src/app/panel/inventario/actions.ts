"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session";
import { parseAdjustment, parseLoss } from "@/lib/inventario/validation";
import { callRpc } from "@/lib/produccion/rpc";
import type { ActionState } from "@/lib/produccion/state";

const BASE = "/panel/inventario";

// Los saldos cambian en el inventario, en la lista de lotes y en la trazabilidad del lote.
function refresh(lotId: string) {
  revalidatePath(BASE);
  revalidatePath(`${BASE}/${lotId}`);
  revalidatePath(`/panel/lotes/${lotId}`);
}

// Solo la administración ajusta (REQUISITOS 5). La base lo vuelve a exigir: aquí solo se evita viajar en vano.
// El responsable, el tipo de movimiento y la marca de merma los fija la base; el navegador solo aporta el lote,
// el sentido, los kg (texto) y el motivo.
export async function ajustarInventario(_previous: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const parsed = parseAdjustment(form);
  if (!parsed.ok) return { error: parsed.error };

  const result = await callRpc("ajustar_inventario", parsed.value);
  if (!result.ok) return { error: result.error };
  refresh(parsed.value.p_lote);
  return { ok: "Ajuste registrado. Se añadió al libro de movimientos del lote." };
}

export async function registrarMerma(_previous: ActionState, form: FormData): Promise<ActionState> {
  await requireRole("admin");
  const parsed = parseLoss(form);
  if (!parsed.ok) return { error: parsed.error };

  const result = await callRpc("registrar_merma", parsed.value);
  if (!result.ok) return { error: result.error };
  refresh(parsed.value.p_lote);
  return { ok: "Merma registrada. Se descontó de los kg disponibles del lote." };
}
