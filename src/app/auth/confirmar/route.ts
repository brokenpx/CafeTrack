import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { isProtectedAccessOpen } from "@/lib/auth/gate";
import { createActionClient } from "@/lib/supabase/server";

// Enlace de la invitación (plantilla de correo del proyecto):
//   {{ .SiteURL }}/auth/confirmar?token_hash={{ .TokenHash }}&type=invite
// Solo acepta invitaciones. La sesión resultante no autoriza nada: sin perfil activo, RLS no concede acceso.
export async function GET(request: NextRequest) {
  if (!isProtectedAccessOpen()) redirect("/acceso-cerrado");

  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  let verified = false;
  if (tokenHash && tokenHash.length <= 512 && type === "invite") {
    try {
      const supabase = await createActionClient();
      const { error } = await supabase.auth.verifyOtp({ type: "invite", token_hash: tokenHash });
      verified = !error;
    } catch {
      verified = false;
    }
  }
  // El destino es fijo: no se acepta ningún parámetro de redirección.
  redirect(verified ? "/auth/definir-contrasena" : "/acceso?aviso=enlace");
}
