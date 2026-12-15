import type { Balance } from "./types";

// Sumas y presentación de kilogramos sin coma flotante: se convierte a milésimas enteras (la escala de la
// base es NUMERIC(12,3)) y se suma con BigInt. Un total nunca arrastra errores como 0.30000000000000004.
export function toMilli(kg: number): bigint {
  if (!Number.isFinite(kg)) throw new RangeError("Cantidad no finita");
  return BigInt(Math.round(kg * 1000));
}

export function sumMilli(values: readonly number[]): bigint {
  return values.reduce((total, value) => total + toMilli(value), 0n);
}

// Hasta 3 decimales, sin ceros finales y con separador de miles, igual que formatKg.
export function formatMilliKg(milli: bigint): string {
  const negative = milli < 0n;
  const abs = negative ? -milli : milli;
  const whole = (abs / 1000n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = (abs % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""} kg`;
}

export type Totals = { physical: bigint; reserved: bigint; available: bigint; sold: bigint; loss: bigint };

export function totalsOf(balances: readonly Balance[]): Totals {
  return {
    physical: sumMilli(balances.map((item) => item.physicalKg)),
    reserved: sumMilli(balances.map((item) => item.reservedKg)),
    available: sumMilli(balances.map((item) => item.availableKg)),
    sold: sumMilli(balances.map((item) => item.soldKg)),
    loss: sumMilli(balances.map((item) => item.lossKg)),
  };
}

// Situación del lote para la lista, con texto (nunca solo color).
export type Situation = "agotado" | "reservado" | "disponible";

export const SITUATION_LABELS: Record<Situation, string> = {
  agotado: "Agotado",
  reservado: "Todo reservado",
  disponible: "Con disponible",
};

export function situationOf(balance: Balance): Situation {
  if (toMilli(balance.physicalKg) === 0n) return "agotado";
  return toMilli(balance.availableKg) === 0n ? "reservado" : "disponible";
}
