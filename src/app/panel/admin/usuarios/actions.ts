"use server";

import { revalidatePath } from "next/cache";
import type { AdminState } from "@/lib/auth/admin-state";
import { findAccount, inviteByEmail, type AuthAccount } from "@/lib/auth/invitations";
import type { Role } from "@/lib/auth/roles";
import { requireRole } from "@/lib/auth/session";
import { parseActivity, parseInvite, parseRegistration, parseRoleChange } from "@/lib/auth/validation";
import { createActionClient } from "@/lib/supabase/server";

const PAGE = "/panel/admin/usuarios";
const UNAVAILABLE = "La administración de cuentas no está disponible. Revisa la configuración del servidor.";
const GENERIC = "No se pudo completar la operación.";

// PostgreSQL decide la autorización final. Aquí solo se traduce el resultado, sin exponer mensajes internos.
function rpcMessage(error: { code?: string }): string {
  if (error.code === "42501") {
    return "La base de datos rechazó la operación: no es posible sobre tu propia cuenta, sobre el último administrador ni sobre cuentas con vínculos comerciales.";
  }
  if (error.code === "22023") return "Los datos enviados no son válidos.";
  return GENERIC;
}

// El perfil copia el correo de Auth (autoridad). Se registra con la sesión del administrador, no con la clave secreta.
async function registerProfile(account: AuthAccount, nombre: string, rol: Role): Promise<AdminState> {
  const supabase = await createActionClient();
  const { error } = await supabase.rpc("registrar_perfil", {
    p_id: account.id,
    p_nombre: nombre,
    p_email: account.email,
    p_rol: rol,
  });
  if (error) return { error: rpcMessage(error) };
  revalidatePath(PAGE);
  return { ok: `Perfil registrado para ${account.email}. Queda inactivo hasta que lo habilites.` };
}

export async function invitarUsuario(_previous: AdminState, form: FormData): Promise<AdminState> {
  await requireRole("admin");
  const parsed = parseInvite(form);
  if (!parsed.ok) return { error: parsed.error };

  let account: AuthAccount | null;
  try {
    account = await inviteByEmail(parsed.value.email);
  } catch {
    return { error: UNAVAILABLE };
  }
  if (!account) {
    return { error: "No se pudo enviar la invitación. Si el correo ya tiene una cuenta, complétala en «Cuentas sin perfil»." };
  }
  const result = await registerProfile(account, parsed.value.nombre, parsed.value.rol);
  if (result && "error" in result) {
    // Las dos mitades pueden fallar por separado: la cuenta existe y se completa por el mismo UUID.
    return { error: `Invitación enviada, pero el perfil no se registró. Complétalo en «Cuentas sin perfil». ${result.error}` };
  }
  return { ok: `Invitación enviada a ${account.email}. Su perfil quedó registrado e inactivo hasta que lo habilites.` };
}

export async function completarRegistro(_previous: AdminState, form: FormData): Promise<AdminState> {
  await requireRole("admin");
  const parsed = parseRegistration(form);
  if (!parsed.ok) return { error: parsed.error };

  let account: AuthAccount | null;
  try {
    account = await findAccount(parsed.value.id);
  } catch {
    return { error: UNAVAILABLE };
  }
  if (!account) return { error: "La cuenta indicada no existe en Auth." };
  return registerProfile(account, parsed.value.nombre, parsed.value.rol);
}

export async function cambiarRol(_previous: AdminState, form: FormData): Promise<AdminState> {
  await requireRole("admin");
  const parsed = parseRoleChange(form);
  if (!parsed.ok) return { error: parsed.error };
  const supabase = await createActionClient();
  const { error } = await supabase.rpc("asignar_rol", { p_id: parsed.value.id, p_rol: parsed.value.rol });
  if (error) return { error: rpcMessage(error) };
  revalidatePath(PAGE);
  return { ok: "Rol actualizado. La cuenta quedó inactiva: habilítala de nuevo y deberá iniciar sesión otra vez." };
}

export async function cambiarActividad(_previous: AdminState, form: FormData): Promise<AdminState> {
  await requireRole("admin");
  const parsed = parseActivity(form);
  if (!parsed.ok) return { error: parsed.error };

  if (parsed.value.activo) {
    // Solo se habilita una cuenta cuyo correo ya fue verificado en Auth.
    let account: AuthAccount | null;
    try {
      account = await findAccount(parsed.value.id);
    } catch {
      return { error: UNAVAILABLE };
    }
    if (!account?.confirmed) return { error: "La persona aún no confirmó su correo con el enlace de invitación." };
  }
  const supabase = await createActionClient();
  const { error } = await supabase.rpc("cambiar_actividad", { p_id: parsed.value.id, p_activo: parsed.value.activo });
  if (error) return { error: rpcMessage(error) };
  revalidatePath(PAGE);
  return { ok: parsed.value.activo ? "Cuenta habilitada." : "Cuenta inactivada. Su siguiente operación será rechazada." };
}
