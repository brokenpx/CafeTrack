export const ROLES = ["admin", "distributor", "buyer"] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administración",
  distributor: "Distribuidor",
  buyer: "Comprador",
};

const HOME: Record<Role, string> = {
  admin: "/panel/admin",
  distributor: "/panel/distribuidor",
  buyer: "/panel/comprador",
};

// Solo orienta la navegación. La autorización se decide en el servidor y en PostgreSQL.
export function homeFor(role: Role): string {
  return HOME[role];
}
