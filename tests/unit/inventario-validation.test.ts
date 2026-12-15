import { describe, expect, it } from "vitest";
import { parseAdjustment, parseLoss } from "@/lib/inventario/validation";
import { form } from "./auth-support";

const KEY = "00000000-0000-4000-8000-0000000000a1";
const LOT = "00000000-0000-4000-8000-0000000000b2";

const good = { clave: KEY, lote: LOT, sentido: "entrada", cantidad: "12.345", motivo: "Conteo físico ficticio" };

describe("parseAdjustment", () => {
  it("lee los cinco campos y deja los kg como texto, sin convertirlos", () => {
    const parsed = parseAdjustment(form(good));
    expect(parsed).toEqual({
      ok: true,
      value: { p_clave: KEY, p_lote: LOT, p_sentido: "entrada", p_cantidad: "12.345", p_motivo: "Conteo físico ficticio" },
    });
    // El cero final se conserva: la base lo cuenta como decimal y rechazaría un cuarto decimal.
    const trailing = parseAdjustment(form({ ...good, cantidad: "12.500" }));
    expect(trailing.ok && trailing.value.p_cantidad).toBe("12.500");
  });

  it("recorta el motivo y acepta salida", () => {
    const parsed = parseAdjustment(form({ ...good, sentido: "salida", motivo: "  Se cayó un saco  " }));
    expect(parsed.ok && parsed.value).toMatchObject({ p_sentido: "salida", p_motivo: "Se cayó un saco" });
  });

  it("solo lee las claves declaradas", () => {
    const parsed = parseAdjustment(form({
      ...good, tipo: "dispatch", merma: "true", is_loss: "true", rol: "admin", precio: "1", saldo: "9", pedido: LOT, responsable: LOT,
    }));
    expect(parsed.ok && Object.keys(parsed.value).sort()).toEqual(["p_cantidad", "p_clave", "p_lote", "p_motivo", "p_sentido"]);
  });

  it.each([
    ["sin clave", { clave: "" }, /caducó/],
    ["clave que no es UUID", { clave: "1234" }, /caducó/],
    ["sin lote", { lote: "" }, /lote indicado/],
    ["lote que no es UUID", { lote: "../../etc" }, /lote indicado/],
    ["sin sentido", { sentido: "" }, /suma o resta/],
    ["sentido de la base", { sentido: "adjustment_in" }, /suma o resta/],
    ["sentido en mayúsculas", { sentido: "ENTRADA" }, /suma o resta/],
    ["sin cantidad", { cantidad: "" }, /Escribe la cantidad/],
    ["cantidad cero", { cantidad: "0" }, /mayor que cero/],
    ["cantidad cero con decimales", { cantidad: "0.000" }, /mayor que cero/],
    ["cantidad con coma", { cantidad: "12,5" }, /punto decimal/],
    ["cantidad negativa", { cantidad: "-5" }, /punto decimal/],
    ["cantidad con signo más", { cantidad: "+5" }, /punto decimal/],
    ["notación científica", { cantidad: "1e2" }, /punto decimal/],
    ["NaN", { cantidad: "NaN" }, /punto decimal/],
    ["Infinity", { cantidad: "Infinity" }, /punto decimal/],
    ["cuatro decimales", { cantidad: "1.2345" }, /3 decimales/],
    ["cuatro decimales con cero final", { cantidad: "1.2340" }, /3 decimales/],
    ["diez enteros", { cantidad: "1000000000" }, /9 enteros/],
    ["sin motivo", { motivo: "" }, /Escribe el motivo/],
    ["motivo en blanco", { motivo: "   \t " }, /Escribe el motivo/],
    ["motivo de 501 caracteres", { motivo: "x".repeat(501) }, /hasta 500/],
    ["motivo con salto de línea", { motivo: "dos\nlíneas" }, /sin caracteres de control/],
    ["motivo con carácter de control", { motivo: "mal\u0001motivo" }, /sin caracteres de control/],
  ])("rechaza %s", (_label, patch, message) => {
    const parsed = parseAdjustment(form({ ...good, ...patch }));
    expect(parsed.ok).toBe(false);
    expect(!parsed.ok && parsed.error).toMatch(message);
  });

  it("acepta los límites: 9 enteros con 3 decimales y un motivo de 500 caracteres", () => {
    expect(parseAdjustment(form({ ...good, cantidad: "999999999.999" })).ok).toBe(true);
    expect(parseAdjustment(form({ ...good, cantidad: "0.001" })).ok).toBe(true);
    expect(parseAdjustment(form({ ...good, cantidad: "7" })).ok).toBe(true);
    expect(parseAdjustment(form({ ...good, motivo: "x".repeat(500) })).ok).toBe(true);
  });
});

describe("parseLoss", () => {
  const lossForm: Record<string, string> = { ...good };
  delete lossForm.sentido;

  it("lee clave, lote, kg y motivo, sin sentido", () => {
    const parsed = parseLoss(form(lossForm));
    expect(parsed).toEqual({
      ok: true,
      value: { p_clave: KEY, p_lote: LOT, p_cantidad: "12.345", p_motivo: "Conteo físico ficticio" },
    });
  });

  it("ignora un sentido enviado y no exige uno", () => {
    const parsed = parseLoss(form({ ...lossForm, sentido: "entrada" }));
    expect(parsed.ok && Object.keys(parsed.value)).not.toContain("p_sentido");
  });

  it.each([
    ["sin motivo", { motivo: "" }],
    ["cantidad cero", { cantidad: "0" }],
    ["cantidad con coma", { cantidad: "1,5" }],
    ["sin lote", { lote: "" }],
    ["sin clave", { clave: "" }],
  ])("rechaza %s", (_label, patch) => {
    expect(parseLoss(form({ ...lossForm, ...patch })).ok).toBe(false);
  });
});
