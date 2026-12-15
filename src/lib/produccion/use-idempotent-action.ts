"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "./state";

type Action = (previous: ActionState, form: FormData) => Promise<ActionState>;

// La clave de reintento nace en el servidor al dibujar el formulario (misma en el HTML y en la hidratación).
// Un doble clic o un reintento de red reenvían la misma clave y la base devuelve el registro ya creado.
// Tras un éxito se estrena otra clave y el formulario se vacía (su «key» cambia), de modo que enviar de nuevo
// registre un dato distinto y no repita el anterior. Tras un error la clave se conserva: no se guardó nada.
export function useIdempotentAction(action: Action, initialKey: string) {
  const [key, setKey] = useState(initialKey);
  const [state, formAction] = useActionState<ActionState, FormData>(async (previous, form) => {
    const result = await action(previous, form);
    if (result && "ok" in result) setKey(crypto.randomUUID());
    return result;
  }, null);
  return { state, formAction, idempotencyKey: key };
}
