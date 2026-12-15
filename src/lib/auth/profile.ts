import { isRole, type Role } from "./roles";

export type Actor = {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: Role;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

// Convierte una fila de profiles en el actor. Cualquier dato ausente, inactivo o inconsistente
// con la identidad verificada produce null (denegar).
export function parseProfile(row: unknown, expectedId: string): Actor | null {
  if (typeof row !== "object" || row === null) return null;
  const r = row as Record<string, unknown>;
  if (r.id !== expectedId || r.is_active !== true || !isRole(r.role)) return null;
  if (typeof r.full_name !== "string" || typeof r.email !== "string") return null;
  return {
    id: expectedId,
    email: r.email,
    fullName: r.full_name,
    phone: typeof r.phone === "string" ? r.phone : null,
    role: r.role,
  };
}
