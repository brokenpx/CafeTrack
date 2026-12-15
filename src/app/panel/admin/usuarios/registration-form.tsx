"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { RoleSelect } from "@/components/ui/role-select";
import { StateAlert } from "@/components/ui/state-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import type { AdminState } from "@/lib/auth/admin-state";
import { completarRegistro } from "./actions";

// Completa el perfil de una cuenta de Auth sin perfil. El correo se toma de Auth, no del formulario.
export function RegistrationForm({ id, email }: { id: string; email: string }) {
  const [state, action] = useActionState<AdminState, FormData>(completarRegistro, null);
  return (
    <form action={action} className="grid gap-4 rounded-xl border border-pine/15 bg-white p-4" noValidate>
      <input type="hidden" name="id" value={id} />
      <p className="font-semibold">{email}</p>
      <StateAlert state={state} />
      <Field name="nombre" label="Nombre" required maxLength={120} autoComplete="off" />
      <RoleSelect label="Rol" idPrefix={`registro-${id}`} />
      <SubmitButton pending="Registrando…">Completar registro</SubmitButton>
    </form>
  );
}
