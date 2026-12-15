// Presentación de cantidades y fechas. Sin dependencias de ICU: el resultado es el mismo en cualquier equipo.
// Lima está en UTC-5 todo el año (sin horario de verano), igual que la base de datos usa America/Lima.

const LIMA_OFFSET_MS = 5 * 60 * 60 * 1000;
const pad = (n: number) => String(n).padStart(2, "0");

function limaParts(iso: string): { y: number; m: number; d: number; hh: number; mm: number } | null {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return null;
  const lima = new Date(time - LIMA_OFFSET_MS);
  return {
    y: lima.getUTCFullYear(),
    m: lima.getUTCMonth() + 1,
    d: lima.getUTCDate(),
    hh: lima.getUTCHours(),
    mm: lima.getUTCMinutes(),
  };
}

export function formatLimaDateTime(iso: string): string {
  const p = limaParts(iso);
  return p ? `${pad(p.d)}/${pad(p.m)}/${p.y} ${pad(p.hh)}:${pad(p.mm)}` : "—";
}

// Fecha de calendario (sin hora), p. ej. la cosecha: «2026-11-30» se muestra como «30/11/2026».
export function formatDate(value: string | null): string {
  if (!value) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "—";
}

// Kilogramos con hasta 3 decimales, sin ceros finales y con separador de miles.
export function formatKg(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const [whole, fraction = ""] = value.toFixed(3).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const trimmed = fraction.replace(/0+$/, "");
  return `${grouped}${trimmed ? `.${trimmed}` : ""} kg`;
}

// Hasta 2 decimales, sin ceros finales. «null» es «no medido», no cero.
export function formatScore(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const [whole, fraction = ""] = value.toFixed(2).split(".");
  const trimmed = fraction.replace(/0+$/, "");
  return `${whole}${trimmed ? `.${trimmed}` : ""}`;
}

export function formatPercent(value: number | null): string {
  const score = formatScore(value);
  return score === "—" ? score : `${score} %`;
}

export const MOVEMENT_LABELS: Record<string, string> = {
  entry: "Entrada inicial",
  reservation: "Reserva",
  release: "Liberación",
  dispatch: "Despacho",
  adjustment_in: "Ajuste de entrada",
  adjustment_out: "Ajuste de salida",
};

// Una salida marcada como pérdida es una merma: se distingue del ajuste de salida corriente.
export function movementLabel(type: string, isLoss = false): string {
  if (type === "adjustment_out" && isLoss) return "Merma";
  return Object.hasOwn(MOVEMENT_LABELS, type) ? MOVEMENT_LABELS[type] : "Movimiento";
}
