"use server";

import { redirect } from "next/navigation";
import { connection } from "next/server";
import { isProtectedAccessOpen } from "@/lib/auth/gate";
import type { FormState } from "@/lib/auth/form-state";
import { homeFor } from "@/lib/auth/roles";
import { loadActor } from "@/lib/auth/session";
import { parseLogin } from "@/lib/auth/validation";
import { createActionClient } from "@/lib/supabase/server";

const GENERIC = "Correo o contraseña incorrectos.";
const UNAVAILABLE = "El servicio de acceso no está disponible. Inténtalo más tarde.";
const NOT_ENABLED = "Tu cuenta aún no está habilitada. Consulta con la administración.";

export async function iniciarSesion(_previous: FormState, form: FormData): Promise<FormState> {
  await connection();
  if (!isProtectedAccessOpen()) redirect("/acceso-cerrado");

  const parsed = parseLogin(form);
  if (!parsed.ok) return { error: parsed.error };

  let supabase: Awaited<ReturnType<typeof createActionClient>>;
  try {
    supabase = await createActionClient();
  } catch {
    return { error: UNAVAILABLE };
  }
  const { error } = await supabase.auth.signInWithPassword(parsed.value);
  // Mismo mensaje para cuenta inexistente y contraseña errónea: no se enumeran cuentas.
  if (error) return { error: GENERIC };

  // Con credenciales válidas, el perfil debe existir y estar activo. Si no, no se deja sesión abierta.
  const actor = await loadActor(supabase);
  if (!actor) {
    await supabase.auth.signOut({ scope: "local" });
    return { error: NOT_ENABLED };
  }
  redirect(homeFor(actor.role));
}

export async function cerrarSesion(): Promise<void> {
  await connection();
  if (isProtectedAccessOpen()) {
    try {
      const supabase = await createActionClient();
      // Solo esta sesión: otras sesiones del mismo usuario siguen válidas (S22).
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      // Sin Auth disponible no hay sesión que cerrar desde aquí.
    }
    redirect("/acceso?aviso=cerrada");
  }
  redirect("/acceso-cerrado");
}
