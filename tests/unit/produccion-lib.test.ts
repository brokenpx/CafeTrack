import { describe, expect, it, vi } from "vitest";
import { rpcMessage } from "@/lib/produccion/errors";
import {
  formatDate,
  formatKg,
  formatLimaDateTime,
  formatPercent,
  formatScore,
  movementLabel,
} from "@/lib/produccion/format";
import {
  parseAssessmentRow,
  parseLotRow,
  parseMovementRow,
  parseNameRow,
  parseProducerRow,
} from "@/lib/produccion/rows";

vi.mock("server-only", () => ({}));

const ID = "00000000-0000-4000-8000-0000000000b2";
const OTHER = "00000000-0000-4000-8000-0000000000c3";

describe("rpcMessage", () => {
  it.each([
    ["PRODUCTOR_ARCHIVADO", /archivado/],
    ["PRODUCTOR_CON_LOTES", /ya tiene lotes/],
    ["DISTRIBUIDOR_INACTIVO", /inactivo/],
    ["CODIGO_NO_DISPONIBLE", /código del lote/],
    ["IDEMPOTENCIA_CONFLICTO", /ya se envió/],
  ])("traduce %s", (token, expected) => {
    expect(rpcMessage({ code: "55000", message: token })).toMatch(expected);
  });

  it("traduce los códigos genéricos sin exponer el mensaje de la base", () => {
    expect(rpcMessage({ code: "42501", message: "insufficient_privilege" })).toMatch(/permiso/);
    expect(rpcMessage({ code: "22023", message: "invalid_parameter_value" })).toMatch(/no son válidos/);
    const secret = rpcMessage({ code: "XX000", message: "relation public.profiles contains secret detail" });
    expect(secret).toBe("No se pudo completar la operación. Inténtalo de nuevo.");
    expect(secret).not.toMatch(/profiles|secret|relation/);
  });

  it("tolera errores sin mensaje ni código", () => {
    expect(rpcMessage({})).toMatch(/No se pudo/);
    expect(rpcMessage({ message: undefined, code: undefined })).toMatch(/No se pudo/);
  });
});

describe("format", () => {
  it("formatea kilogramos con miles y sin ceros finales", () => {
    expect(formatKg(125.5)).toBe("125.5 kg");
    expect(formatKg(1000)).toBe("1,000 kg");
    expect(formatKg(1234567.891)).toBe("1,234,567.891 kg");
    expect(formatKg(0.001)).toBe("0.001 kg");
    expect(formatKg(Number.NaN)).toBe("—");
  });

  it("distingue «no medido» de cero", () => {
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent(0)).toBe("0 %");
    expect(formatPercent(11.5)).toBe("11.5 %");
    expect(formatPercent(100)).toBe("100 %");
    expect(formatScore(null)).toBe("—");
    expect(formatScore(84.25)).toBe("84.25");
    expect(formatPercent(Number.NaN)).toBe("—");
  });

  it("muestra las fechas en hora de Lima (UTC-5) sin depender del equipo", () => {
    expect(formatLimaDateTime("2026-12-14T14:30:00+00:00")).toBe("14/12/2026 09:30");
    expect(formatLimaDateTime("2026-12-14T03:00:00Z")).toBe("13/12/2026 22:00");
    expect(formatLimaDateTime("no es fecha")).toBe("—");
    expect(formatDate("2026-11-30")).toBe("30/11/2026");
    expect(formatDate(null)).toBe("—");
    expect(formatDate("2026-11-30T00:00")).toBe("—");
  });

  it("nombra los movimientos y no inventa tipos", () => {
    expect(movementLabel("entry")).toBe("Entrada inicial");
    expect(movementLabel("toString")).toBe("Movimiento");
    expect(movementLabel("otro")).toBe("Movimiento");
  });
});

const producerRow = {
  id: ID, distributor_id: OTHER, name: "Ana", document_number: null, phone: "999", department: "Junín",
  province: "Chanchamayo", district: "Perené", locality: "Loc", farm_name: null, latitude: -12.5, longitude: "-75.25",
  archived_at: null, created_at: "2026-12-14T10:00:00+00:00",
};
const lotRow = {
  id: ID, code: "LT-20261214-ABC234", producer_id: OTHER, distributor_id: OTHER, variety: "Caturra", harvest_date: null,
  received_at: "2026-12-14T14:30:00+00:00", process_type: "washed", received_weight_kg: "125.500", status: "activo", notes: null,
};

describe("parseo de filas", () => {
  it("convierte una fila de productor y acepta numéricos como texto", () => {
    expect(parseProducerRow(producerRow)).toMatchObject({ id: ID, name: "Ana", latitude: -12.5, longitude: -75.25, archivedAt: null });
  });

  it.each([
    ["sin nombre", { name: "" }],
    ["id inválido", { id: "x" }],
    ["sin localidad", { locality: null }],
    ["distribuidor inválido", { distributor_id: 5 }],
  ])("descarta un productor %s", (_label, patch) => {
    expect(parseProducerRow({ ...producerRow, ...patch })).toBeNull();
  });

  it("convierte un lote y descarta procesos o estados desconocidos", () => {
    expect(parseLotRow(lotRow)).toMatchObject({ code: "LT-20261214-ABC234", receivedWeightKg: 125.5, processType: "washed" });
    expect(parseLotRow({ ...lotRow, process_type: "tostado" })).toBeNull();
    expect(parseLotRow({ ...lotRow, status: "vendido" })).toBeNull();
    expect(parseLotRow({ ...lotRow, received_weight_kg: "abc" })).toBeNull();
    expect(parseLotRow({ ...lotRow, received_weight_kg: Number.POSITIVE_INFINITY })).toBeNull();
  });

  it("conserva null como «no medido» en las evaluaciones", () => {
    const row = {
      id: ID, lot_id: OTHER, assessed_by: OTHER, assessed_at: "2026-12-14T15:00:00+00:00", moisture_percent: 0,
      defect_percent: null, cupping_score: null, classification: null, observations: "ok",
    };
    expect(parseAssessmentRow(row)).toMatchObject({ moisturePercent: 0, defectPercent: null, observations: "ok" });
    expect(parseAssessmentRow({ ...row, assessed_by: "x" })).toBeNull();
  });

  it("convierte movimientos y nombres, y descarta lo incompleto", () => {
    const movement = { id: ID, movement_type: "entry", quantity_kg: 125.5, performed_by: OTHER, created_at: "2026-12-14T14:30:00+00:00" };
    expect(parseMovementRow(movement)).toMatchObject({ type: "entry", quantityKg: 125.5 });
    expect(parseMovementRow({ ...movement, quantity_kg: null })).toBeNull();
    expect(parseNameRow({ id: ID, full_name: "Luis" })).toEqual({ id: ID, name: "Luis" });
    expect(parseNameRow({ id: ID, name: "Productor" })).toEqual({ id: ID, name: "Productor" });
    expect(parseNameRow({ id: "x", full_name: "Luis" })).toBeNull();
    expect(parseNameRow(null)).toBeNull();
    expect(parseProducerRow("texto")).toBeNull();
  });
});
