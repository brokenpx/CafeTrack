"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/auth/form-state";
import { definirContrasena } from "./actions";

export function PasswordForm() {
  const [state, action] = useActionState<FormState, FormData>(definirContrasena, null);
  return (
    <form action={action} className="grid gap-5" noValidate>
      {state && <Alert tone="error">{state.error}</Alert>}
      <Field
        name="contrasena"
        label="Contraseña nueva"
        type="password"
        autoComplete="new-password"
        required
        minLength={12}
        maxLength={72}
        hint="Entre 12 y 72 caracteres."
      />
      <Field name="confirmacion" label="Repite la contraseña" type="password" autoComplete="new-password" required maxLength={72} />
      <SubmitButton pending="Guardando…">Definir contraseña</SubmitButton>
    </form>
  );
}
