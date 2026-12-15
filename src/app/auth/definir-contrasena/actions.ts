"use server";

import { redirect } from "next/navigation";
import { connection } from "next/server";
import { isProtectedAccessOpen } from "@/lib/auth/gate";
import type { FormState } from "@/lib/auth/form-state";
import { parsePassword } from "@/lib/auth/validation";
import { createActionClient } from "@/lib/supabase/server";

export async function definirContrasena(_previous: FormState, form: FormData): Promise<FormState> {
  await connection();
  if (!isProtectedAccessOpen()) redirect("/acceso-cerrado");

  const supabase = await createActionClient();
  const { data, error: userError } = await supabase.auth.getUser();
  if (userError || !data.user) redirect("/acceso?aviso=enlace");

  const parsed = parsePassword(form);
  if (!parsed.ok) return { error: parsed.error };

  const { error } = await supabase.auth.updateUser({ password: parsed.value.password });
  if (error) return { error: "No se pudo definir la contraseña. Prueba con otra más larga o pide una invitación nueva." };

  // La sesión de invitación no se autenticó con contraseña: el acceso operativo exige entrar con ella.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/acceso?aviso=clave");
}
