import { describe, expect, it, vi } from "vitest";
import {
  formatMilliKg,
  SITUATION_LABELS,
  situationOf,
  sumMilli,
  toMilli,
  totalsOf,
} from "@/lib/inventario/balance";
import { listBalances } from "@/lib/inventario/queries";
import { parseBalanceRow } from "@/lib/inventario/rows";
import type { Balance } from "@/lib/inventario/types";
import { LIST_LIMIT } from "@/lib/produccion/queries";
import { movementLabel } from "@/lib/produccion/format";
import { parseMovementRow } from "@/lib/produccion/rows";

vi.mock("server-only", () => ({}));

const L = "00000000-0000-4000-8000-0000000000d4";
const P = "00000000-0000-4000-8000-0000000000c3";

const row = { lote_id: L, codigo: "LT-1", estado: "activo", fisico: 90, reservado: 70, disponible: 20, vendido: 0, merma: 10 };
const balance = (patch: Partial<Balance> = {}): Balance => ({
  lotId: L, code: "LT-1", status: "activo", physicalKg: 90, reservedKg: 70, availableKg: 20, soldKg: 0, lossKg: 10, ...patch,
});

describe("parseBalanceRow", () => {
  it("convierte una fila de saldos_inventario", () => {
    expect(parseBalanceRow(row)).toEqual(balance());
  });

  it("acepta cantidades como texto numérico (PostgREST puede enviar NUMERIC como cadena)", () => {
    expect(parseBalanceRow({ ...row, fisico: "90.000", disponible: "20.000" })).toEqual(balance());
  });

  it.each([
    ["sin identificador", { lote_id: "x" }],
    ["sin código", { codigo: "" }],
    ["estado desconocido", { estado: "otro" }],
    ["físico nulo", { fisico: null }],
    ["reservado ausente", { reservado: undefined }],
    ["disponible no numérico", { disponible: "mucho" }],
    ["vendido infinito", { vendido: Infinity }],
    ["merma nula", { merma: null }],
  ])("descarta una fila con %s", (_label, patch) => {
    expect(parseBalanceRow({ ...row, ...patch })).toBeNull();
  });

  it("descarta valores que no son filas", () => {
    for (const value of [null, undefined, "x", 3, []]) expect(parseBalanceRow(value)).toBeNull();
  });
});

describe("sumas exactas en milésimas", () => {
  it("no arrastra los errores de la coma flotante", () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sumMilli([0.1, 0.2])).toBe(300n);
    expect(formatMilliKg(sumMilli([0.1, 0.2]))).toBe("0.3 kg");
    expect(sumMilli([12.345, 0.001, 999999999.999])).toBe(1000000012345n);
  });

  it("redondea al entero más cercano: 1.005 kg × 1000 es 1004.9999999999999 en coma flotante y debe valer 1005", () => {
    expect(1.005 * 1000).toBeLessThan(1005);
    expect(toMilli(1.005)).toBe(1005n);
    expect(sumMilli([1.005, 2.001])).toBe(3006n);
    expect(formatMilliKg(sumMilli([1.005, 2.001]))).toBe("3.006 kg");
  });

  it("suma 200 lotes sin desviarse", () => {
    const values = Array.from({ length: 200 }, () => 0.001);
    expect(sumMilli(values)).toBe(200n);
    expect(formatMilliKg(sumMilli(values))).toBe("0.2 kg");
  });

  it("convierte con redondeo a la milésima y rechaza valores no finitos", () => {
    expect(toMilli(12.345)).toBe(12345n);
    expect(toMilli(999999999.999)).toBe(999999999999n);
    expect(() => toMilli(Number.NaN)).toThrow(RangeError);
    expect(() => toMilli(Infinity)).toThrow(RangeError);
  });

  it("formatea kg con miles, sin ceros finales y con signo", () => {
    expect(formatMilliKg(0n)).toBe("0 kg");
    expect(formatMilliKg(1n)).toBe("0.001 kg");
    expect(formatMilliKg(125500n)).toBe("125.5 kg");
    expect(formatMilliKg(1234567890n)).toBe("1,234,567.89 kg");
    expect(formatMilliKg(999999999999n)).toBe("999,999,999.999 kg");
    expect(formatMilliKg(-2500n)).toBe("-2.5 kg");
  });

  it("totaliza cada columna por separado", () => {
    const totals = totalsOf([balance(), balance({ physicalKg: 0.1, reservedKg: 0.2, availableKg: 0.3, soldKg: 5, lossKg: 0.001 })]);
    expect(totals).toEqual({ physical: 90100n, reserved: 70200n, available: 20300n, sold: 5000n, loss: 10001n });
  });

  it("sin lotes el total es cero", () => {
    expect(totalsOf([])).toEqual({ physical: 0n, reserved: 0n, available: 0n, sold: 0n, loss: 0n });
  });
});

describe("situación del lote", () => {
  it.each([
    [{ physicalKg: 0, reservedKg: 0, availableKg: 0 }, "agotado"],
    [{ physicalKg: 70, reservedKg: 70, availableKg: 0 }, "reservado"],
    [{ physicalKg: 90, reservedKg: 70, availableKg: 20 }, "disponible"],
    [{ physicalKg: 0.001, reservedKg: 0, availableKg: 0.001 }, "disponible"],
  ])("%j es %s", (patch, expected) => {
    expect(situationOf(balance(patch))).toBe(expected);
    expect(SITUATION_LABELS[expected as keyof typeof SITUATION_LABELS]).toMatch(/\w/);
  });
});

describe("listBalances", () => {
  function client(result: { data?: unknown; error?: unknown }) {
    const calls: unknown[][] = [];
    const limit = vi.fn(async (...args: unknown[]) => { calls.push(args); return { data: null, error: null, ...result }; });
    const rpc = vi.fn(() => ({ limit }));
    return { client: { rpc } as never, rpc, limit, calls };
  }

  it("lee saldos_inventario bajo RLS con límite y sin argumentos", async () => {
    const fake = client({ data: [row] });
    expect(await listBalances(fake.client)).toEqual({ ok: true, data: { rows: [balance()], truncated: false } });
    expect(fake.rpc).toHaveBeenCalledWith("saldos_inventario");
    expect(fake.limit).toHaveBeenCalledWith(LIST_LIMIT);
  });

  it("distingue un error de lectura de una lista vacía", async () => {
    expect(await listBalances(client({ error: { code: "XX000" } }).client)).toEqual({ ok: false });
    expect(await listBalances(client({ data: [] }).client)).toEqual({ ok: true, data: { rows: [], truncated: false } });
    expect(await listBalances(client({ data: null }).client)).toEqual({ ok: true, data: { rows: [], truncated: false } });
  });

  it("«truncated» se calcula sobre las filas recibidas, no sobre las que sobreviven", async () => {
    const rows = Array.from({ length: LIST_LIMIT }, () => row);
    rows[0] = { ...row, fisico: null } as never;
    const result = await listBalances(client({ data: rows }).client);
    expect(result.ok && result.data.truncated).toBe(true);
    expect(result.ok && result.data.rows).toHaveLength(LIST_LIMIT - 1);
  });
});

describe("libro de movimientos con motivo y merma", () => {
  const base = { id: L, movement_type: "adjustment_out", quantity_kg: 10, performed_by: P, created_at: "2026-12-15T10:00:00+00:00" };

  it("lee la marca de merma y el motivo", () => {
    expect(parseMovementRow({ ...base, is_loss: true, reason: "Humedad" })).toMatchObject({ isLoss: true, reason: "Humedad" });
    expect(parseMovementRow({ ...base, is_loss: false, reason: "Conteo" })).toMatchObject({ isLoss: false, reason: "Conteo" });
  });

  it("sin motivo ni marca (entradas) no inventa nada", () => {
    expect(parseMovementRow({ ...base, movement_type: "entry", is_loss: false, reason: null })).toMatchObject({ isLoss: false, reason: null });
    expect(parseMovementRow({ ...base, movement_type: "entry" })).toMatchObject({ isLoss: false, reason: null });
    // Una marca que no sea exactamente verdadera no cuenta como merma.
    expect(parseMovementRow({ ...base, is_loss: "true" })).toMatchObject({ isLoss: false });
  });

  it("solo una salida marcada como pérdida se rotula «Merma»", () => {
    expect(movementLabel("adjustment_out", true)).toBe("Merma");
    expect(movementLabel("adjustment_out", false)).toBe("Ajuste de salida");
    expect(movementLabel("adjustment_out")).toBe("Ajuste de salida");
    expect(movementLabel("adjustment_in", true)).toBe("Ajuste de entrada");
    expect(movementLabel("entry", true)).toBe("Entrada inicial");
    expect(movementLabel("desconocido")).toBe("Movimiento");
  });
});
