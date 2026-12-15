import { isUuid } from "@/lib/auth/profile";
import {
  isProcessType,
  type Assessment,
  type Lot,
  type Movement,
  type Producer,
} from "./types";

// Convierte filas de PostgREST en tipos de la aplicación. Una fila con forma inesperada produce null
// y se descarta: nunca se muestra información a medias ni se rompe la página.
type Row = Record<string, unknown>;

export const asRow = (value: unknown): Row | null => (typeof value === "object" && value !== null ? (value as Row) : null);
export const str = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

export function num(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && /^-?[0-9]+(\.[0-9]+)?$/.test(value)) return Number(value);
  return null;
}

export function parseProducerRow(value: unknown): Producer | null {
  const r = asRow(value);
  if (!r || !isUuid(r.id) || !isUuid(r.distributor_id)) return null;
  const name = str(r.name);
  const department = str(r.department);
  const province = str(r.province);
  const district = str(r.district);
  const locality = str(r.locality);
  const createdAt = str(r.created_at);
  if (!name || !department || !province || !district || !locality || !createdAt) return null;
  return {
    id: r.id,
    distributorId: r.distributor_id,
    name,
    documentNumber: str(r.document_number),
    phone: str(r.phone),
    department,
    province,
    district,
    locality,
    farmName: str(r.farm_name),
    latitude: num(r.latitude),
    longitude: num(r.longitude),
    archivedAt: str(r.archived_at),
    createdAt,
  };
}

export function parseLotRow(value: unknown): Lot | null {
  const r = asRow(value);
  if (!r || !isUuid(r.id) || !isUuid(r.producer_id) || !isUuid(r.distributor_id)) return null;
  const code = str(r.code);
  const variety = str(r.variety);
  const receivedAt = str(r.received_at);
  const weight = num(r.received_weight_kg);
  if (!code || !variety || !receivedAt || weight === null || !isProcessType(r.process_type)) return null;
  if (r.status !== "activo" && r.status !== "archivado") return null;
  return {
    id: r.id,
    code,
    producerId: r.producer_id,
    distributorId: r.distributor_id,
    variety,
    harvestDate: str(r.harvest_date),
    receivedAt,
    processType: r.process_type,
    receivedWeightKg: weight,
    status: r.status,
    notes: str(r.notes),
  };
}

export function parseAssessmentRow(value: unknown): Assessment | null {
  const r = asRow(value);
  if (!r || !isUuid(r.id) || !isUuid(r.lot_id) || !isUuid(r.assessed_by)) return null;
  const assessedAt = str(r.assessed_at);
  if (!assessedAt) return null;
  return {
    id: r.id,
    lotId: r.lot_id,
    assessedBy: r.assessed_by,
    assessedAt,
    moisturePercent: num(r.moisture_percent),
    defectPercent: num(r.defect_percent),
    cuppingScore: num(r.cupping_score),
    classification: str(r.classification),
    observations: str(r.observations),
  };
}

export function parseMovementRow(value: unknown): Movement | null {
  const r = asRow(value);
  if (!r || !isUuid(r.id) || !isUuid(r.performed_by)) return null;
  const type = str(r.movement_type);
  const createdAt = str(r.created_at);
  const quantity = num(r.quantity_kg);
  if (!type || !createdAt || quantity === null) return null;
  return {
    id: r.id,
    type,
    quantityKg: quantity,
    performedBy: r.performed_by,
    createdAt,
    isLoss: r.is_loss === true,
    reason: str(r.reason),
  };
}

export function parseNameRow(value: unknown): { id: string; name: string } | null {
  const r = asRow(value);
  const name = r ? str(r.full_name ?? r.name) : null;
  return r && isUuid(r.id) && name ? { id: r.id, name } : null;
}
