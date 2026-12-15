import { isUuid } from "@/lib/auth/profile";
import { asRow, num, str } from "@/lib/produccion/rows";
import type { Balance } from "./types";

// Fila de `saldos_inventario`. Una fila con forma inesperada produce null y se descarta: nunca se muestra
// un saldo a medias. Todas las cantidades son obligatorias (la base devuelve ceros, no nulos).
export function parseBalanceRow(value: unknown): Balance | null {
  const r = asRow(value);
  if (!r || !isUuid(r.lote_id)) return null;
  const code = str(r.codigo);
  const physical = num(r.fisico);
  const reserved = num(r.reservado);
  const available = num(r.disponible);
  const sold = num(r.vendido);
  const loss = num(r.merma);
  if (!code || physical === null || reserved === null || available === null || sold === null || loss === null) return null;
  if (r.estado !== "activo" && r.estado !== "archivado") return null;
  return {
    lotId: r.lote_id,
    code,
    status: r.estado,
    physicalKg: physical,
    reservedKg: reserved,
    availableKg: available,
    soldKg: sold,
    lossKg: loss,
  };
}
