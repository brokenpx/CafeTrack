"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/auth/form-state";
import { editarContacto } from "./actions";

type Props = { fullName: string; phone: string | null };

export function ContactForm({ fullName, phone }: Props) {
  const [state, action] = useActionState<FormState, FormData>(editarContacto, null);
  return (
    <form action={action} className="grid max-w-md gap-5" noValidate>
      {state && <Alert tone="error">{state.error}</Alert>}
      <Field name="nombre" label="Nombre" defaultValue={fullName} required maxLength={120} autoComplete="name" />
      <Field
        name="telefono"
        label="Teléfono (opcional)"
        defaultValue={phone ?? ""}
        type="tel"
        maxLength={30}
        autoComplete="tel"
        hint="Contacto privado. Al guardar deberás iniciar sesión de nuevo."
      />
      <SubmitButton pending="Guardando…">Guardar datos</SubmitButton>
    </form>
  );
}
