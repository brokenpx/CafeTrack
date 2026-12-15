"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/auth/profile";
import { requireRoles } from "@/lib/auth/session";
import { callRpc } from "@/lib/produccion/rpc";
import type { ActionState } from "@/lib/produccion/state";
import { parseProducerArchive, parseProducerCreate, parseProducerEdit } from "@/lib/produccion/validation";

const LIST = "/panel/productores";
const GENERIC = "No se pudo completar la operación. Inténtalo de nuevo.";

// Cada acción exige rol operativo en el servidor y PostgreSQL decide de nuevo con RLS y las funciones.
// El responsable del productor nunca viaja del navegador: lo fija la sesión (el administrador lo elige entre
// distribuidores activos y la base lo comprueba).
export async function crearProductor(_previous: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requireRoles("admin", "distributor");
  const parsed = parseProducerCreate(form, actor.role === "admin" ? "admin" : "distributor");
  if (!parsed.ok) return { error: parsed.error };

  const result = await callRpc("crear_productor", parsed.value);
  if (!result.ok) return { error: result.error };
  if (!isUuid(result.data)) return { error: GENERIC };
  revalidatePath(LIST);
  redirect(`${LIST}/${result.data}?creado=1`);
}

export async function editarProductor(_previous: ActionState, form: FormData): Promise<ActionState> {
  await requireRoles("admin", "distributor");
  const parsed = parseProducerEdit(form);
  if (!parsed.ok) return { error: parsed.error };

  const result = await callRpc("editar_productor", parsed.value);
  if (!result.ok) return { error: result.error };
  revalidatePath(LIST);
  revalidatePath(`${LIST}/${parsed.value.p_id}`);
  return { ok: "Datos del productor guardados." };
}

export async function archivarProductor(_previous: ActionState, form: FormData): Promise<ActionState> {
  await requireRoles("admin", "distributor");
  const parsed = parseProducerArchive(form);
  if (!parsed.ok) return { error: parsed.error };

  const result = await callRpc("archivar_productor", parsed.value);
  if (!result.ok) return { error: result.error };
  revalidatePath(LIST);
  revalidatePath(`${LIST}/${parsed.value.p_id}`);
  return {
    ok: parsed.value.p_archivar
      ? "Productor archivado. No se podrán recibir lotes nuevos hasta restaurarlo."
      : "Productor restaurado. Ya se pueden recibir lotes.",
  };
}
