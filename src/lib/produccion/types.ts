import type { Balance } from "@/lib/inventario/types";

// Tipos de lectura de la fase 3. Reflejan solo las columnas que el cliente puede ver bajo RLS.
// Las cantidades llegan como número desde PostgREST (NUMERIC con 12 dígitos significativos como máximo).

export const PROCESS_TYPES = ["washed", "natural", "honey"] as const;
export type ProcessType = (typeof PROCESS_TYPES)[number];

export const PROCESS_LABELS: Record<ProcessType, string> = {
  washed: "Lavado",
  natural: "Natural",
  honey: "Honey",
};

export function isProcessType(value: unknown): value is ProcessType {
  return typeof value === "string" && (PROCESS_TYPES as readonly string[]).includes(value);
}

export type Producer = {
  id: string;
  distributorId: string;
  name: string;
  documentNumber: string | null;
  phone: string | null;
  department: string;
  province: string;
  district: string;
  locality: string;
  farmName: string | null;
  latitude: number | null;
  longitude: number | null;
  archivedAt: string | null;
  createdAt: string;
};

export type Lot = {
  id: string;
  code: string;
  producerId: string;
  distributorId: string;
  variety: string;
  harvestDate: string | null;
  receivedAt: string;
  processType: ProcessType;
  receivedWeightKg: number;
  status: "activo" | "archivado";
  notes: string | null;
};

export type Assessment = {
  id: string;
  lotId: string;
  assessedBy: string;
  assessedAt: string;
  moisturePercent: number | null;
  defectPercent: number | null;
  cuppingScore: number | null;
  classification: string | null;
  observations: string | null;
};

export type Movement = {
  id: string;
  type: string;
  quantityKg: number;
  performedBy: string;
  createdAt: string;
  // Fase 4: marca de merma y motivo (obligatorio en ajustes y mermas; ausente en el resto).
  isLoss: boolean;
  reason: string | null;
};

export type Distributor = { id: string; name: string };

export type LotTrace = {
  lot: Lot;
  producer: Producer | null;
  distributorName: string | null;
  assessments: Assessment[];
  movements: Movement[];
  // La lectura llegó al límite: faltan movimientos más recientes.
  movementsTruncated: boolean;
  // Saldos calculados por la base (fase 4). null si la base no devolvió ninguno para este lote.
  balance: Balance | null;
  // Nombres de las personas que aparecen en evaluaciones y movimientos y que el actor puede ver bajo RLS.
  people: Record<string, string>;
};
