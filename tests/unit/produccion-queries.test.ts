import { describe, expect, it, vi } from "vitest";
import {
  ASSESSMENT_COLUMNS,
  getLotTrace,
  getProducer,
  LIST_LIMIT,
  listDistributors,
  listLots,
  listProducers,
  LOT_COLUMNS,
  MOVEMENT_COLUMNS,
  personNames,
  PRODUCER_COLUMNS,
  producerNames,
} from "@/lib/produccion/queries";

vi.mock("server-only", () => ({}));

const P = "00000000-0000-4000-8000-0000000000b2";
const D = "00000000-0000-4000-8000-0000000000c3";
const L = "00000000-0000-4000-8000-0000000000d4";
const A = "00000000-0000-4000-8000-0000000000e5";
const ADMIN = "00000000-0000-4000-8000-0000000000f6";

type Result = { data?: unknown; error?: unknown };
type Call = { table: string; method: string; args: unknown[] };

// Cliente de Supabase simulado: cada tabla devuelve su resultado y se registran las llamadas del encadenado.
function fakeDb(tables: Record<string, Result>, rpcs: Record<string, Result> = {}) {
  const calls: Call[] = [];
  const rpc = (name: string, args?: unknown) => {
    calls.push({ table: "rpc:" + name, method: "rpc", args: [args] });
    return Promise.resolve({ data: null, error: null, ...rpcs[name] });
  };
  const from = (table: string) => {
    const result = (): Result => ({ data: null, error: null, ...tables[table] });
    const builder: Record<string, unknown> = {
      then: (resolve: (value: Result) => unknown) => resolve(result()),
    };
    for (const method of ["select", "eq", "in", "order", "limit"]) {
      builder[method] = (...args: unknown[]) => {
        calls.push({ table, method, args });
        return builder;
      };
    }
    builder.maybeSingle = async () => {
      calls.push({ table, method: "maybeSingle", args: [] });
      return result();
    };
    return builder;
  };
  return { client: { from, rpc } as never, calls };
}

const producer = {
  id: P, distributor_id: D, name: "Ana", document_number: null, phone: null, department: "Junín", province: "Chanchamayo",
  district: "Perené", locality: "Loc", farm_name: null, latitude: null, longitude: null, archived_at: null,
  created_at: "2026-12-14T10:00:00+00:00",
};
const lot = {
  id: L, code: "LT-20261214-ABC234", producer_id: P, distributor_id: D, variety: "Caturra", harvest_date: "2026-11-30",
  received_at: "2026-12-14T14:30:00+00:00", process_type: "washed", received_weight_kg: 125.5, status: "activo", notes: null,
};
const assessment = {
  id: A, lot_id: L, assessed_by: ADMIN, assessed_at: "2026-12-14T15:00:00+00:00", moisture_percent: 11.5,
  defect_percent: null, cupping_score: null, classification: null, observations: null,
};
const movement = {
  id: ADMIN, movement_type: "entry", quantity_kg: 125.5, performed_by: D, created_at: "2026-12-14T14:30:00+00:00",
  is_loss: false, reason: null,
};
const balanceRow = {
  lote_id: L, codigo: "LT-20261214-ABC234", estado: "activo", fisico: 125.5, reservado: 0, disponible: 125.5, vendido: 0, merma: 0,
};

describe("lecturas de productores", () => {
  it("lista con las columnas permitidas, orden estable y límite", async () => {
    const { client, calls } = fakeDb({ producers: { data: [producer] } });
    const result = await listProducers(client);
    expect(result).toEqual({ ok: true, data: { rows: [expect.objectContaining({ id: P, name: "Ana" })], truncated: false } });
    expect(calls).toContainEqual({ table: "producers", method: "select", args: [PRODUCER_COLUMNS] });
    expect(calls).toContainEqual({ table: "producers", method: "limit", args: [LIST_LIMIT] });
    // Nunca pide la clave de reintento (el cliente no tiene permiso) ni columnas de otras tablas.
    expect(PRODUCER_COLUMNS).not.toMatch(/idempotency/);
  });

  it("avisa cuando la lista llega al límite y descarta filas mal formadas", async () => {
    const rows = Array.from({ length: LIST_LIMIT }, () => producer);
    rows[0] = { ...producer, name: "" };
    const { client } = fakeDb({ producers: { data: rows } });
    const result = await listProducers(client);
    expect(result.ok && result.data.truncated).toBe(true);
    expect(result.ok && result.data.rows).toHaveLength(LIST_LIMIT - 1);
  });

  it("distingue un error de lectura de una lista vacía", async () => {
    expect(await listProducers(fakeDb({ producers: { error: { code: "XX000" } } }).client)).toEqual({ ok: false });
    expect(await listProducers(fakeDb({ producers: { data: [] } }).client)).toEqual({
      ok: true, data: { rows: [], truncated: false },
    });
  });

  it("un productor ajeno o inexistente es null; un id inválido ni consulta", async () => {
    const empty = fakeDb({ producers: { data: null } });
    expect(await getProducer(empty.client, P)).toEqual({ ok: true, data: null });
    const invalid = fakeDb({});
    expect(await getProducer(invalid.client, "no-uuid")).toEqual({ ok: true, data: null });
    expect(invalid.calls).toEqual([]);
    expect(await getProducer(fakeDb({ producers: { error: {} } }).client, P)).toEqual({ ok: false });
    const found = await getProducer(fakeDb({ producers: { data: producer } }).client, P);
    expect(found.ok && found.data?.name).toBe("Ana");
  });

  it("los distribuidores son solo los activos con ese rol", async () => {
    const { client, calls } = fakeDb({ profiles: { data: [{ id: D, full_name: "Luis" }, { id: "x", full_name: "Mal" }] } });
    expect(await listDistributors(client)).toEqual({ ok: true, data: [{ id: D, name: "Luis" }] });
    expect(calls).toContainEqual({ table: "profiles", method: "eq", args: ["role", "distributor"] });
    expect(calls).toContainEqual({ table: "profiles", method: "eq", args: ["is_active", true] });
    expect(await listDistributors(fakeDb({ profiles: { error: {} } }).client)).toEqual({ ok: false });
  });
});

describe("lecturas de lotes", () => {
  it("lista los más recientes primero y filtra por productor", async () => {
    const { client, calls } = fakeDb({ coffee_lots: { data: [lot] } });
    const result = await listLots(client, P);
    expect(result.ok && result.data.rows[0].code).toBe("LT-20261214-ABC234");
    expect(calls).toContainEqual({ table: "coffee_lots", method: "select", args: [LOT_COLUMNS] });
    expect(calls).toContainEqual({ table: "coffee_lots", method: "eq", args: ["producer_id", P] });
    expect(calls).toContainEqual({ table: "coffee_lots", method: "order", args: ["received_at", { ascending: false }] });
    // No se piden precio ni publicación en la fase 3.
    expect(LOT_COLUMNS).not.toMatch(/price|publish/);
  });

  it("un filtro con id inválido no consulta y devuelve una lista vacía", async () => {
    const { client, calls } = fakeDb({ coffee_lots: { data: [lot] } });
    expect(await listLots(client, "x")).toEqual({ ok: true, data: { rows: [], truncated: false } });
    expect(calls).toEqual([]);
    expect(await listLots(fakeDb({ coffee_lots: { error: {} } }).client)).toEqual({ ok: false });
  });

  it("resuelve nombres sin consultar cuando no hay identificadores válidos", async () => {
    const none = fakeDb({});
    expect(await producerNames(none.client, ["x"])).toEqual({ ok: true, data: {} });
    expect(await personNames(none.client, [])).toEqual({ ok: true, data: {} });
    expect(none.calls).toEqual([]);

    const names = fakeDb({ producers: { data: [{ id: P, name: "Ana" }] }, profiles: { data: [{ id: D, full_name: "Luis" }] } });
    expect(await producerNames(names.client, [P, P])).toEqual({ ok: true, data: { [P]: "Ana" } });
    expect(await personNames(names.client, [D])).toEqual({ ok: true, data: { [D]: "Luis" } });
    expect(names.calls.find((call) => call.method === "in" && call.table === "producers")?.args).toEqual(["id", [P]]);
    expect(await personNames(fakeDb({ profiles: { error: {} } }).client, [D])).toEqual({ ok: false });
  });
});

describe("getLotTrace", () => {
  const tables = {
    coffee_lots: { data: lot },
    producers: { data: producer },
    quality_assessments: { data: [assessment] },
    inventory_movements: { data: [movement] },
    profiles: { data: [{ id: D, full_name: "Luis" }, { id: ADMIN, full_name: "Admin" }] },
  };
  const rpcs = { saldos_inventario: { data: [balanceRow] } };
  const db = (overrides: Record<string, Result> = {}, rpcOverrides: Record<string, Result> = {}) =>
    fakeDb({ ...tables, ...overrides }, { ...rpcs, ...rpcOverrides });

  it("reúne lote, origen, responsable, evaluaciones, movimientos y saldo", async () => {
    const { client, calls } = db();
    const result = await getLotTrace(client, L);
    expect(result.ok).toBe(true);
    if (!result.ok || !result.data) throw new Error("sin trazabilidad");
    expect(result.data.lot.code).toBe("LT-20261214-ABC234");
    expect(result.data.producer?.name).toBe("Ana");
    expect(result.data.distributorName).toBe("Luis");
    expect(result.data.assessments).toHaveLength(1);
    expect(result.data.movements[0]).toMatchObject({ type: "entry", quantityKg: 125.5, isLoss: false, reason: null });
    expect(result.data.movementsTruncated).toBe(false);
    expect(result.data.balance).toEqual({
      lotId: L, code: "LT-20261214-ABC234", status: "activo", physicalKg: 125.5, reservedKg: 0, availableKg: 125.5, soldKg: 0, lossKg: 0,
    });
    expect(result.data.people).toEqual({ [D]: "Luis", [ADMIN]: "Admin" });
    expect(calls).toContainEqual({ table: "quality_assessments", method: "select", args: [ASSESSMENT_COLUMNS] });
    expect(calls).toContainEqual({ table: "inventory_movements", method: "select", args: [MOVEMENT_COLUMNS] });
    // El saldo lo calcula la base para ese lote; la aplicación no lo deduce de las filas.
    expect(calls).toContainEqual({ table: "rpc:saldos_inventario", method: "rpc", args: [{ p_lote: L }] });
    // La evaluación más reciente va primero y el historial de movimientos es cronológico.
    expect(calls).toContainEqual({ table: "quality_assessments", method: "order", args: ["assessed_at", { ascending: false }] });
    expect(calls).toContainEqual({ table: "inventory_movements", method: "order", args: ["created_at", { ascending: true }] });
    expect(MOVEMENT_COLUMNS).not.toMatch(/idempotency/);
    expect(MOVEMENT_COLUMNS).toMatch(/is_loss/);
    expect(MOVEMENT_COLUMNS).toMatch(/reason/);
  });

  it("un lote ajeno, inexistente o con id inválido es null", async () => {
    expect(await getLotTrace(db({ coffee_lots: { data: null } }).client, L)).toEqual({ ok: true, data: null });
    const invalid = db();
    expect(await getLotTrace(invalid.client, "x")).toEqual({ ok: true, data: null });
    expect(invalid.calls).toEqual([]);
  });

  it.each(["coffee_lots", "producers", "quality_assessments", "inventory_movements", "profiles"])(
    "si falla la lectura de %s, falla toda la vista (un historial incompleto no parece vacío)",
    async (table) => {
      const result = await getLotTrace(db({ [table]: { data: null, error: { code: "XX000" } } }).client, L);
      expect(result).toEqual({ ok: false });
    },
  );

  it("si falla la lectura del saldo, falla toda la vista (no se muestran ceros inventados)", async () => {
    const result = await getLotTrace(db({}, { saldos_inventario: { data: null, error: { code: "XX000" } } }).client, L);
    expect(result).toEqual({ ok: false });
  });

  it("sin fila de saldo o con una fila inválida, el saldo es null y el resto se conserva", async () => {
    for (const data of [[], null, [{ ...balanceRow, fisico: null }], [{ ...balanceRow, estado: "otro" }]]) {
      const result = await getLotTrace(db({}, { saldos_inventario: { data } }).client, L);
      expect(result.ok && result.data?.balance).toBeNull();
      expect(result.ok && result.data?.movements).toHaveLength(1);
    }
  });

  it("avisa cuando los movimientos llegan al límite de lectura", async () => {
    const rows = Array.from({ length: LIST_LIMIT }, () => movement);
    const result = await getLotTrace(db({ inventory_movements: { data: rows } }).client, L);
    expect(result.ok && result.data?.movementsTruncated).toBe(true);
  });

  it("sin evaluaciones el historial queda vacío pero válido", async () => {
    const result = await getLotTrace(db({ quality_assessments: { data: [] } }).client, L);
    expect(result.ok && result.data?.assessments).toEqual([]);
  });
});