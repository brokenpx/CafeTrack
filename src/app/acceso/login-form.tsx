"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/auth/form-state";
import { iniciarSesion } from "./actions";

export function LoginForm() {
  const [state, action] = useActionState<FormState, FormData>(iniciarSesion, null);
  return (
    <form action={action} className="grid gap-5" noValidate>
      {state && <Alert tone="error">{state.error}</Alert>}
      <Field name="correo" label="Correo electrónico" type="email" autoComplete="username" required maxLength={254} />
      <Field name="contrasena" label="Contraseña" type="password" autoComplete="current-password" required maxLength={72} />
      <SubmitButton pending="Ingresando…">Ingresar</SubmitButton>
    </form>
  );
}
