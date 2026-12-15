"use client";

import { Field } from "@/components/ui/field";
import { SelectField } from "@/components/ui/select-field";
import { StateAlert } from "@/components/ui/state-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextAreaField } from "@/components/ui/textarea-field";
import { PROCESS_LABELS, PROCESS_TYPES } from "@/lib/produccion/types";
import { useIdempotentAction } from "@/lib/produccion/use-idempotent-action";
import { evaluarLote, recibirLote } from "./actions";

type ProducerOption = { id: string; label: string };

export function ReceiveLotForm({
  initialKey,
  producers,
  selected,
}: {
  initialKey: string;
  producers: readonly ProducerOption[];
  selected?: string;
}) {
  const { state, formAction, idempotencyKey } = useIdempotentAction(recibirLote, initialKey);
  return (
    <form key={idempotencyKey} action={formAction} className="grid max-w-xl gap-5" noValidate>
      <StateAlert state={state} />
      <input type="hidden" name="clave" value={idempotencyKey} />
      <SelectField
        name="productor"
        label="Productor"
        placeholder="Elige un productor"
        required
        defaultValue={selected}
        options={producers.map((item) => ({ value: item.id, label: item.label }))}
      />
      <Field name="variedad" label="Variedad" required maxLength={80} autoComplete="off" hint="Por ejemplo, Caturra o Typica." />
      <SelectField
        name="proceso"
        label="Proceso"
        placeholder="Elige el proceso"
        required
        options={PROCESS_TYPES.map((type) => ({ value: type, label: PROCESS_LABELS[type] }))}
      />
      <Field name="cosecha" label="Fecha de cosecha (opcional)" type="date" min="2000-01-01" />
      <Field
        name="recibido"
        label="Recepción (hora de Lima)"
        type="datetime-local"
        required
        min="2000-01-01T00:00"
        hint="Fecha y hora en que llegó el café. No puede ser futura."
      />
      <Field
        name="peso"
        label="Peso recibido (kg)"
        required
        inputMode="decimal"
        maxLength={13}
        autoComplete="off"
        hint="Usa punto decimal, hasta 3 decimales. Este peso crea la entrada inicial de inventario."
      />
      <TextAreaField name="notas" label="Notas (opcional)" maxLength={1000} />
      <SubmitButton pending="Registrando…">Recibir lote</SubmitButton>
    </form>
  );
}

export function AssessmentForm({ lotId, initialKey }: { lotId: string; initialKey: string }) {
  const { state, formAction, idempotencyKey } = useIdempotentAction(evaluarLote, initialKey);
  return (
    <form key={idempotencyKey} action={formAction} className="grid max-w-xl gap-5" noValidate>
      <StateAlert state={state} />
      <input type="hidden" name="clave" value={idempotencyKey} />
      <input type="hidden" name="lote" value={lotId} />
      <p className="text-sm text-ink">
        Completa solo lo que midiste: lo que dejes vacío queda como «no medido». Cada evaluación se añade al
        historial y no reemplaza a las anteriores.
      </p>
      <Field name="humedad" label="Humedad (%)" inputMode="decimal" maxLength={6} autoComplete="off"
        hint="De 0 a 100, hasta 2 decimales." />
      <Field name="defectos" label="Defectos (%)" inputMode="decimal" maxLength={6} autoComplete="off"
        hint="De 0 a 100, hasta 2 decimales." />
      <Field name="puntaje" label="Puntaje de catación" inputMode="decimal" maxLength={6} autoComplete="off"
        hint="De 0 a 100, hasta 2 decimales." />
      <Field name="clasificacion" label="Clasificación" maxLength={80} autoComplete="off"
        hint="Texto libre, p. ej. «Especial». No es una certificación." />
      <TextAreaField name="observaciones" label="Observaciones" maxLength={1000} />
      <SubmitButton pending="Guardando…">Registrar evaluación</SubmitButton>
    </form>
  );
}
