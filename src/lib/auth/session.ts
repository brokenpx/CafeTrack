import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isProtectedAccessOpen } from "./gate";
import { isUuid, parseProfile, type Actor } from "./profile";
import { homeFor, type Role } from "./roles";

// Identidad verificada de la petición. El rol sale únicamente de profiles (RLS), nunca de
// user_metadata, del token ni de un formulario. Cualquier fallo devuelve null (denegar).
type Client = Awaited<ReturnType<typeof createClient>>;

export async function loadActor(supabase: Client): Promise<Actor | null> {
  try {
    const { data: claimsData, error } = await supabase.auth.getClaims();
    const claims = claimsData?.claims;
    if (error || !claims || !isUuid(claims.sub) || claims.is_anonymous === true) return null;

    // getUser consulta a Auth: una sesión cerrada o revocada deja de servir aunque el JWT no haya expirado.
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || userData.user?.id !== claims.sub) return null;

    const { data: row, error: rowError } = await supabase
      .from("profiles")
      .select("id, full_name, email, phone, role, is_active")
      .eq("id", claims.sub)
      .maybeSingle();
    if (rowError) return null;
    return parseProfile(row, claims.sub);
  } catch {
    return null;
  }
}

export const getActor = cache(async (): Promise<Actor | null> => {
  try {
    return await loadActor(await createClient());
  } catch {
    return null; // Configuración ausente o inválida: sin identidad.
  }
});

// Las páginas protegidas se evalúan en cada petición: la compuerta no puede quedar fijada en la compilación.
export async function requireActor(): Promise<Actor> {
  await connection();
  if (!isProtectedAccessOpen()) redirect("/acceso-cerrado");
  const actor = await getActor();
  if (!actor) redirect("/acceso");
  return actor;
}

export async function requireRole(role: Role): Promise<Actor> {
  return requireRoles(role);
}

// Para módulos operativos compartidos (administración y distribución). Cualquier otro rol vuelve a su panel.
export async function requireRoles(...roles: Role[]): Promise<Actor> {
  const actor = await requireActor();
  if (!roles.includes(actor.role)) redirect(homeFor(actor.role));
  return actor;
}
