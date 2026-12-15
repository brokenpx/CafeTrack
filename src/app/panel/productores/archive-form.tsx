"use client";

import { useActionState } from "react";
import { StateAlert } from "@/components/ui/state-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ActionState } from "@/lib/produccion/state";
import { archivarProductor } from "./actions";

// Archivar impide recibir lotes nuevos; los lotes y la trazabilidad existentes no se tocan. Es reversible.
export function ArchiveForm({ id, archived }: { id: string; archived: boolean }) {
  const [state, formAction] = useActionState<ActionState, FormData>(archivarProductor, null);
  return (
    <form action={formAction} className="grid max-w-xl gap-4">
      <StateAlert state={state} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="archivar" value={archived ? "false" : "true"} />
      <p className="text-ink">
        {archived
          ? "El productor está archivado: no admite lotes nuevos. Restáuralo para volver a recibir café."
          : "Archivar impide recibir lotes nuevos de este productor. Se puede revertir en cualquier momento."}
      </p>
      <div>
        <SubmitButton variant="quiet" pending={archived ? "Restaurando…" : "Archivando…"}>
          {archived ? "Restaurar productor" : "Archivar productor"}
        </SubmitButton>
      </div>
    </form>
  );
}
