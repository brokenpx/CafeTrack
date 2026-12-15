"use client";

import { useActionState } from "react";
import { RoleSelect } from "@/components/ui/role-select";
import { StateAlert } from "@/components/ui/state-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import type { AdminState } from "@/lib/auth/admin-state";
import type { Role } from "@/lib/auth/roles";
import { cambiarActividad, cambiarRol } from "./actions";

type Props = { id: string; role: Role; active: boolean };

// La interfaz solo ofrece las acciones. PostgreSQL decide y rechaza las que no corresponden.
export function UserActions({ id, role, active }: Props) {
  const [roleState, roleAction] = useActionState<AdminState, FormData>(cambiarRol, null);
  const [activityState, activityAction] = useActionState<AdminState, FormData>(cambiarActividad, null);
  return (
    <div className="grid gap-3">
      <form action={roleAction} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="id" value={id} />
        <RoleSelect label="Rol" defaultValue={role} idPrefix={`rol-${id}`} />
        <SubmitButton variant="quiet" pending="Guardando…">Cambiar rol</SubmitButton>
      </form>
      <form action={activityAction}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="activo" value={active ? "false" : "true"} />
        <SubmitButton variant="quiet" pending="Guardando…">{active ? "Inactivar" : "Habilitar"}</SubmitButton>
      </form>
      <StateAlert state={roleState} />
      <StateAlert state={activityState} />
    </div>
  );
}
