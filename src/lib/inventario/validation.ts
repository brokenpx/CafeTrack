import type { Parsed } from "@/lib/auth/validation";
import {
  firstError,
  raw,
  readDecimal,
  readId,
  readKey,
  readText,
  value,
} from "@/lib/produccion/validation";
import { isDirection, type AdjustmentDirection } from "./types";

// Validación de los formularios de inventario (fase 4). Reproduce las reglas de private.aplicar_ajuste para dar
// un mensaje claro antes de viajar a la base; la base repite y decide. Solo se leen las claves declaradas:
// cualquier otro campo (rol, precio, saldo, responsable, tipo de movimiento…) se ignora y nunca llega a la
// operación. Los kilogramos viajan como texto con punto: nunca se convierten a número en el servidor.
const KEY_ERROR = "El formulario caducó. Recarga la página e inténtalo de nuevo.";

export type AdjustmentArgs = {
  p_clave: string;
  p_lote: string;
  p_sentido: AdjustmentDirection;
  p_cantidad: string;
  p_motivo: string;
};

export type LossArgs = Omit<AdjustmentArgs, "p_sentido">;

function readCommon(form: FormData): Parsed<Omit<AdjustmentArgs, "p_sentido">> {
  const clave = readKey(form);
  if (!clave) return { ok: false, error: KEY_ERROR };
  const lote = readId(form, "lote");
  if (!lote) return { ok: false, error: "El lote indicado no es válido." };

  const fields = {
    cantidad: readDecimal(form, "cantidad", { label: "la cantidad en kg", intDigits: 9, scale: 3, required: true }),
    motivo: readText(form, "motivo", { label: "el motivo", max: 500, required: true }),
  };
  const error = firstError(fields);
  if (error) return { ok: false, error };

  const cantidad = value(fields.cantidad);
  const motivo = value(fields.motivo);
  if (cantidad === null || Number(cantidad) <= 0) return { ok: false, error: "La cantidad debe ser mayor que cero." };
  if (motivo === null) return { ok: false, error: "Escribe el motivo." };
  return { ok: true, value: { p_clave: clave, p_lote: lote, p_cantidad: cantidad, p_motivo: motivo } };
}

export function parseAdjustment(form: FormData): Parsed<AdjustmentArgs> {
  const sentido = raw(form, "sentido");
  if (!isDirection(sentido)) return { ok: false, error: "Elige si el ajuste suma o resta kg." };
  const common = readCommon(form);
  if (!common.ok) return common;
  return { ok: true, value: { ...common.value, p_sentido: sentido } };
}

export function parseLoss(form: FormData): Parsed<LossArgs> {
  return readCommon(form);
}
