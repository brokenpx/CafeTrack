"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { RoleSelect } from "@/components/ui/role-select";
import { StateAlert } from "@/components/ui/state-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import type { AdminState } from "@/lib/auth/admin-state";
import { invitarUsuario } from "./actions";

export function InviteForm() {
  const [state, action] = useActionState<AdminState, FormData>(invitarUsuario, null);
  return (
    <form action={action} className="grid max-w-md gap-5" noValidate>
      <StateAlert state={state} />
      <Field name="nombre" label="Nombre" required maxLength={120} autoComplete="off" />
      <Field name="correo" label="Correo electrónico" type="email" required maxLength={254} autoComplete="off" />
      <RoleSelect label="Rol" idPrefix="invitar" />
      <SubmitButton pending="Enviando…">Enviar invitación</SubmitButton>
    </form>
  );
}
