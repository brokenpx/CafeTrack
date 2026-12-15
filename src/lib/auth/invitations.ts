import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "./profile";

// Cuenta de Auth reducida a lo necesario. El correo de Auth es la autoridad: el perfil copia ese valor.
export type AuthAccount = { id: string; email: string; confirmed: boolean };

type RawUser = { id?: unknown; email?: unknown; email_confirmed_at?: unknown; is_anonymous?: unknown };

export function toAccount(user: RawUser | null | undefined): AuthAccount | null {
  if (!user || !isUuid(user.id) || typeof user.email !== "string" || user.email.trim() === "") return null;
  if (user.is_anonymous === true) return null;
  return {
    id: user.id,
    email: user.email.trim().toLowerCase(),
    confirmed: typeof user.email_confirmed_at === "string" && user.email_confirmed_at !== "",
  };
}

// Sin redirectTo ni datos: el destino lo fija la plantilla de correo del proyecto y el rol nunca
// viaja en user_metadata ni en el enlace. La invitación solo crea la cuenta de Auth.
export async function inviteByEmail(email: string): Promise<AuthAccount | null> {
  const { data, error } = await createAdminClient().auth.admin.inviteUserByEmail(email);
  return error ? null : toAccount(data.user);
}

export async function findAccount(id: string): Promise<AuthAccount | null> {
  if (!isUuid(id)) return null;
  const { data, error } = await createAdminClient().auth.admin.getUserById(id);
  return error ? null : toAccount(data.user);
}

const PAGE_SIZE = 100;
const MAX_PAGES = 5;

// Cuentas de Auth sin perfil (alta incompleta). Permite reintentar el registro por el mismo UUID.
export async function listUnregistered(registered: ReadonlySet<string>): Promise<AuthAccount[] | null> {
  const admin = createAdminClient();
  const found: AuthAccount[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    if (error) return null;
    for (const user of data.users) {
      const account = toAccount(user);
      if (account && !registered.has(account.id)) found.push(account);
    }
    if (data.users.length < PAGE_SIZE) break;
  }
  return found;
}
