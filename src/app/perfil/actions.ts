"use server";

import { redirect } from "next/navigation";
import { connection } from "next/server";
import { isProtectedAccessOpen } from "@/lib/auth/gate";
import type { FormState } from "@/lib/auth/form-state";
import { getActor } from "@/lib/auth/session";
import { parseContact } from "@/lib/auth/validation";
import { createActionClient } from "@/lib/supabase/server";

export async function editarContacto(_previous: FormState, form: FormData): Promise<FormState> {
  await connection();
  if (!isProtectedAccessOpen()) redirect("/acceso-cerrado");
  if (!(await getActor())) redirect("/acceso");

  // Solo nombre y teléfono. El perfil afectado es siempre el de la sesión (la función lo deriva de ella):
  // role, is_active, id u otros campos del formulario no se leen.
  const parsed = parseContact(form);
  if (!parsed.ok) return { error: parsed.error };

  const supabase = await createActionClient();
  const { error } = await supabase.rpc("editar_contacto", {
    p_nombre: parsed.value.nombre,
    p_telefono: parsed.value.telefono,
  });
  if (error) return { error: "No se pudieron guardar los datos. Inicia sesión de nuevo e inténtalo otra vez." };

  // La base marca el perfil como modificado: la sesión actual deja de ser válida y exige autenticarse de nuevo.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/acceso?aviso=contacto");
}
