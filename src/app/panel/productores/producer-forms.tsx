"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { SelectField } from "@/components/ui/select-field";
import { StateAlert } from "@/components/ui/state-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ActionState } from "@/lib/produccion/state";
import { useIdempotentAction } from "@/lib/produccion/use-idempotent-action";
import type { Distributor, Producer } from "@/lib/produccion/types";
import { crearProductor, editarProductor } from "./actions";

type Defaults = Partial<Record<
  "nombre" | "documento" | "telefono" | "departamento" | "provincia" | "distrito" | "localidad" | "finca" | "latitud" | "longitud",
  string
>>;

function defaultsOf(producer: Producer): Defaults {
  return {
    nombre: producer.name,
    documento: producer.documentNumber ?? "",
    telefono: producer.phone ?? "",
    departamento: producer.department,
    provincia: producer.province,
    distrito: producer.district,
    localidad: producer.locality,
    finca: producer.farmName ?? "",
    latitud: producer.latitude === null ? "" : String(producer.latitude),
    longitud: producer.longitude === null ? "" : String(producer.longitude),
  };
}

// «locked»: con lotes registrados el nombre y la procedencia no cambian (lo impone la base). Los campos se
// envían de todos modos, de solo lectura, para que la operación reciba el registro completo.
function ProducerFields({ defaults = {}, locked = false }: { defaults?: Defaults; locked?: boolean }) {
  return (
    <>
      {locked && (
        <p className="rounded-lg border border-pine/20 bg-white px-4 py-3 text-sm text-ink">
          Este productor ya tiene lotes: el nombre, la procedencia, la finca y las coordenadas no se pueden cambiar.
          Sí puedes editar el documento y el teléfono.
        </p>
      )}
      <Field name="nombre" label="Nombre del productor" required maxLength={120} autoComplete="off"
        defaultValue={defaults.nombre} readOnly={locked} />
      <Field name="documento" label="Documento (opcional)" maxLength={20} autoComplete="off"
        hint="Letras, números y guiones." defaultValue={defaults.documento} />
      <Field name="telefono" label="Teléfono (opcional)" type="tel" maxLength={30} autoComplete="off"
        hint="Dígitos, espacios y los signos + - ( )." defaultValue={defaults.telefono} />
      <fieldset className="grid gap-5">
        <legend className="mb-1 font-serif text-xl font-semibold">Procedencia</legend>
        <Field name="departamento" label="Departamento" required maxLength={80} autoComplete="off"
          defaultValue={defaults.departamento} readOnly={locked} />
        <Field name="provincia" label="Provincia" required maxLength={80} autoComplete="off"
          defaultValue={defaults.provincia} readOnly={locked} />
        <Field name="distrito" label="Distrito" required maxLength={80} autoComplete="off"
          defaultValue={defaults.distrito} readOnly={locked} />
        <Field name="localidad" label="Localidad" required maxLength={120} autoComplete="off"
          defaultValue={defaults.localidad} readOnly={locked} />
        <Field name="finca" label="Finca (opcional)" maxLength={120} autoComplete="off"
          defaultValue={defaults.finca} readOnly={locked} />
        <Field name="latitud" label="Latitud (opcional)" inputMode="decimal" maxLength={11} autoComplete="off"
          hint="Grados decimales con punto, entre -90 y 90. Indica latitud y longitud juntas."
          defaultValue={defaults.latitud} readOnly={locked} />
        <Field name="longitud" label="Longitud (opcional)" inputMode="decimal" maxLength={12} autoComplete="off"
          hint="Grados decimales con punto, entre -180 y 180." defaultValue={defaults.longitud} readOnly={locked} />
      </fieldset>
    </>
  );
}

type CreateProps = {
  initialKey: string;
  // null para un distribuidor: el responsable es su propia sesión y no se elige.
  distributors: readonly Distributor[] | null;
};

export function CreateProducerForm({ initialKey, distributors }: CreateProps) {
  const { state, formAction, idempotencyKey } = useIdempotentAction(crearProductor, initialKey);
  return (
    <form key={idempotencyKey} action={formAction} className="grid max-w-xl gap-5" noValidate>
      <StateAlert state={state} />
      <input type="hidden" name="clave" value={idempotencyKey} />
      {distributors && (
        <SelectField
          name="distribuidor"
          label="Distribuidor responsable"
          placeholder="Elige un distribuidor"
          required
          options={distributors.map((item) => ({ value: item.id, label: item.name }))}
        />
      )}
      <ProducerFields />
      <SubmitButton pending="Guardando…">Registrar productor</SubmitButton>
    </form>
  );
}

export function EditProducerForm({ producer, locked }: { producer: Producer; locked: boolean }) {
  const [state, formAction] = useActionState<ActionState, FormData>(editarProductor, null);
  return (
    <form action={formAction} className="grid max-w-xl gap-5" noValidate>
      <StateAlert state={state} />
      <input type="hidden" name="id" value={producer.id} />
      <ProducerFields defaults={defaultsOf(producer)} locked={locked} />
      <SubmitButton pending="Guardando…">Guardar cambios</SubmitButton>
    </form>
  );
}
