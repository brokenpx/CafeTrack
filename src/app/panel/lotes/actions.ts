"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/auth/profile";
import { requireRoles } from "@/lib/auth/session";
import { callRpc } from "@/lib/produccion/rpc";
import type { ActionState } from "@/lib/produccion/state";
import { parseAssessment, parseLot } from "@/lib/produccion/validation";

const LIST = "/panel/lotes";
const GENERIC = "No se pudo completar la operación. Inténtalo de nuevo.";

// Recibir un lote crea el lote y su entrada inicial en una sola transacción de PostgreSQL. El código, el
// responsable y el instante de registro los fija la base; el navegador solo aporta los datos de la recepción.
export async function recibirLote(_previous: ActionState, form: FormData): Promise<ActionState> {
  await requireRoles("admin", "distributor");
  const parsed = parseLot(form);
  if (!parsed.ok) return { error: parsed.error };

  const result = await callRpc("recibir_lote", parsed.value);
  if (!result.ok) return { error: result.error };
  const data = result.data;
  const id = typeof data === "object" && data !== null ? (data as { id?: unknown }).id : null;
  if (!isUuid(id)) return { error: GENERIC };
  revalidatePath(LIST);
  revalidatePath("/panel/productores");
  redirect(`${LIST}/${id}?creado=1`);
}

// Cada evaluación es una fila nueva: no se edita ni se reemplaza una anterior y nada se certifica.
export async function evaluarLote(_previous: ActionState, form: FormData): Promise<ActionState> {
  await requireRoles("admin", "distributor");
  const parsed = parseAssessment(form);
  if (!parsed.ok) return { error: parsed.error };

  const result = await callRpc("evaluar_lote", parsed.value);
  if (!result.ok) return { error: result.error };
  revalidatePath(`${LIST}/${parsed.value.p_lote}`);
  return { ok: "Evaluación registrada. Se añadió al historial del lote." };
}
