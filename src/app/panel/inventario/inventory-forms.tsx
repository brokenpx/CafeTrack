"use client";

import { Field } from "@/components/ui/field";
import { SelectField } from "@/components/ui/select-field";
import { StateAlert } from "@/components/ui/state-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { ADJUSTMENT_DIRECTIONS, DIRECTION_LABELS } from "@/lib/inventario/types";
import { useIdempotentAction } from "@/lib/produccion/use-idempotent-action";
import { ajustarInventario, registrarMerma } from "./actions";

const QUANTITY_HINT = "Usa punto decimal, hasta 3 decimales (por ejemplo 12.5).";

export function AdjustmentForm({ lotId, initialKey }: { lotId: string; initialKey: string }) {
  const { state, formAction, idempotencyKey } = useIdempotentAction(ajustarInventario, initialKey);
  return (
    <form key={idempotencyKey} action={formAction} className="grid max-w-xl gap-5" noValidate>
      <StateAlert state={state} />
      <input type="hidden" name="clave" value={idempotencyKey} />
      <input type="hidden" name="lote" value={lotId} />
      <p className="text-sm text-ink">
        El ajuste añade un movimiento permanente al libro del lote. Para corregir un error, registra otro ajuste
        en sentido contrario. Una salida solo puede usar los kg disponibles: lo reservado en pedidos no se toca.
      </p>
      <SelectField
        name="sentido"
        label="Sentido del ajuste"
        placeholder="Elige el sentido"
        required
        options={ADJUSTMENT_DIRECTIONS.map((direction) => ({ value: direction, label: DIRECTION_LABELS[direction] }))}
      />
      <Field name="cantidad" label="Cantidad (kg)" required inputMode="decimal" maxLength={13} autoComplete="off" hint={QUANTITY_HINT} />
      <Field name="motivo" label="Motivo" required maxLength={500} autoComplete="off" hint="Obligatorio. Queda registrado con tu nombre y la fecha." />
      <SubmitButton pending="Registrando…">Registrar ajuste</SubmitButton>
    </form>
  );
}

export function LossForm({ lotId, initialKey }: { lotId: string; initialKey: string }) {
  const { state, formAction, idempotencyKey } = useIdempotentAction(registrarMerma, initialKey);
  return (
    <form key={idempotencyKey} action={formAction} className="grid max-w-xl gap-5" noValidate>
      <StateAlert state={state} />
      <input type="hidden" name="clave" value={idempotencyKey} />
      <input type="hidden" name="lote" value={lotId} />
      <p className="text-sm text-ink">
        La merma es una pérdida de café (humedad, plagas, derrames). Resta kg del físico y de lo disponible, y se
        identifica como merma en el libro. No puede consumir kg reservados ni dejar saldo negativo.
      </p>
      <Field name="cantidad" label="Cantidad perdida (kg)" required inputMode="decimal" maxLength={13} autoComplete="off" hint={QUANTITY_HINT} />
      <Field name="motivo" label="Motivo" required maxLength={500} autoComplete="off" hint="Obligatorio. Queda registrado con tu nombre y la fecha." />
      <SubmitButton pending="Registrando…">Registrar merma</SubmitButton>
    </form>
  );
}
