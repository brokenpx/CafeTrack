import { ROLES, ROLE_LABELS, type Role } from "@/lib/auth/roles";

type Props = { name?: string; label: string; defaultValue?: Role; idPrefix: string };

export function RoleSelect({ name = "rol", label, defaultValue = "buyer", idPrefix }: Props) {
  const id = `${idPrefix}-${name}`;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      <select
        id={id}
        name={name}
        defaultValue={defaultValue}
        className="min-h-12 rounded-lg border border-pine/30 bg-white px-3 text-base text-pine"
      >
        {ROLES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
      </select>
    </div>
  );
}
