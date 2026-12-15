// Tipos del inventario (fase 4). Los saldos los calcula la base (`saldos_inventario`); la aplicación solo los
// presenta. Las cantidades llegan como número desde PostgREST (NUMERIC de 12 dígitos significativos como
// máximo por lote), así que son exactas en un double; los totales entre lotes se suman en milésimas enteras.

export type Balance = {
  lotId: string;
  code: string;
  status: "activo" | "archivado";
  physicalKg: number;
  reservedKg: number;
  availableKg: number;
  soldKg: number;
  lossKg: number;
};

export const ADJUSTMENT_DIRECTIONS = ["entrada", "salida"] as const;
export type AdjustmentDirection = (typeof ADJUSTMENT_DIRECTIONS)[number];

export const DIRECTION_LABELS: Record<AdjustmentDirection, string> = {
  entrada: "Entrada: suma kg al lote",
  salida: "Salida: resta kg del lote",
};

export function isDirection(value: unknown): value is AdjustmentDirection {
  return typeof value === "string" && (ADJUSTMENT_DIRECTIONS as readonly string[]).includes(value);
}
