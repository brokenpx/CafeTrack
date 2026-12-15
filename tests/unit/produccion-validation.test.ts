import { describe, expect, it } from "vitest";
import {
  parseAssessment,
  parseLot,
  parseProducerArchive,
  parseProducerCreate,
  parseProducerEdit,
} from "@/lib/produccion/validation";
import { form } from "./auth-support";

const KEY = "00000000-0000-4000-8000-0000000000a1";
const ID = "00000000-0000-4000-8000-0000000000b2";
const DIST = "00000000-0000-4000-8000-0000000000c3";
// 14-dic-2026 12:00 en Lima (UTC-5) = 17:00 UTC
const NOW = Date.parse("2026-12-14T17:00:00Z");

const producer = {
  nombre: "Productor ficticio",
  documento: "",
  telefono: "",
  departamento: "Junín",
  provincia: "Chanchamayo",
  distrito: "Perené",
  localidad: "Localidad ficticia",
  finca: "",
  latitud: "",
  longitud: "",
};

const lot = {
  clave: KEY,
  productor: ID,
  variedad: "Caturra",
  proceso: "washed",
  cosecha: "2026-11-30",
  recibido: "2026-12-14T09:30",
  peso: "125.500",
  notas: "",
};

const assessment = { clave: KEY, lote: ID, humedad: "11.5", defectos: "", puntaje: "", clasificacion: "", observaciones: "" };

function failure<T>(result: { ok: boolean } & T) {
  expect(result.ok).toBe(false);
  return (result as unknown as { error: string }).error;
}

describe("parseProducerCreate", () => {
  it("normaliza espacios y deja lo opcional vacío como null", () => {
    const result = parseProducerCreate(form({ ...producer, clave: KEY, nombre: "  Ana  ", distribuidor: DIST }), "admin");
    expect(result).toEqual({
      ok: true,
      value: {
        p_clave: KEY, p_distribuidor: DIST, p_nombre: "Ana", p_documento: null, p_telefono: null,
        p_departamento: "Junín", p_provincia: "Chanchamayo", p_distrito: "Perené", p_localidad: "Localidad ficticia",
        p_finca: null, p_latitud: null, p_longitud: null,
      },
    });
  });

  it("un distribuidor ignora el responsable del formulario: lo fija la sesión", () => {
    const result = parseProducerCreate(form({ ...producer, clave: KEY, distribuidor: DIST }), "distributor");
    expect(result.ok && result.value.p_distribuidor).toBeNull();
  });

  it("la administración debe elegir un responsable válido", () => {
    expect(failure(parseProducerCreate(form({ ...producer, clave: KEY }), "admin"))).toMatch(/distribuidor/i);
    expect(failure(parseProducerCreate(form({ ...producer, clave: KEY, distribuidor: "no-uuid" }), "admin"))).toMatch(/distribuidor/i);
  });

  it("exige una clave de reintento UUID", () => {
    expect(failure(parseProducerCreate(form({ ...producer }), "distributor"))).toMatch(/caducó/);
    expect(failure(parseProducerCreate(form({ ...producer, clave: "123" }), "distributor"))).toMatch(/caducó/);
  });

  it.each(["nombre", "departamento", "provincia", "distrito", "localidad"])("%s es obligatorio", (field) => {
    expect(failure(parseProducerCreate(form({ ...producer, clave: KEY, [field]: "   " }), "distributor"))).toMatch(/Escribe/);
  });

  it("rechaza longitudes excesivas y caracteres de control", () => {
    expect(failure(parseProducerCreate(form({ ...producer, clave: KEY, nombre: "a".repeat(121) }), "distributor"))).toMatch(/120/);
    expect(failure(parseProducerCreate(form({ ...producer, clave: KEY, nombre: "Ana\nPérez" }), "distributor"))).toMatch(/control/);
    expect(failure(parseProducerCreate(form({ ...producer, clave: KEY, finca: "Fin\u0007ca" }), "distributor"))).toMatch(/control/);
  });

  it("valida documento y teléfono", () => {
    expect(failure(parseProducerCreate(form({ ...producer, clave: KEY, documento: "12 34" }), "distributor"))).toMatch(/documento/i);
    expect(failure(parseProducerCreate(form({ ...producer, clave: KEY, telefono: "abc" }), "distributor"))).toMatch(/teléfono/i);
    expect(parseProducerCreate(form({ ...producer, clave: KEY, documento: "20-1234", telefono: "+51 (064) 123-456" }), "distributor").ok).toBe(true);
  });

  it("las coordenadas van juntas, con punto, hasta 6 decimales y dentro de rango", () => {
    const base = { ...producer, clave: KEY };
    expect(failure(parseProducerCreate(form({ ...base, latitud: "-12.5" }), "distributor"))).toMatch(/juntas/);
    expect(failure(parseProducerCreate(form({ ...base, latitud: "-12,5", longitud: "-75" }), "distributor"))).toMatch(/punto decimal/);
    expect(failure(parseProducerCreate(form({ ...base, latitud: "-12.1234567", longitud: "-75" }), "distributor"))).toMatch(/6 decimales/);
    expect(failure(parseProducerCreate(form({ ...base, latitud: "91", longitud: "0" }), "distributor"))).toMatch(/-90 y 90/);
    expect(failure(parseProducerCreate(form({ ...base, latitud: "0", longitud: "-181" }), "distributor"))).toMatch(/-180 y 180/);
    expect(failure(parseProducerCreate(form({ ...base, latitud: "1e1", longitud: "0" }), "distributor"))).toMatch(/punto decimal/);
    const ok = parseProducerCreate(form({ ...base, latitud: "-12.046374", longitud: "-75.2" }), "distributor");
    expect(ok.ok && [ok.value.p_latitud, ok.value.p_longitud]).toEqual(["-12.046374", "-75.2"]);
  });

  it("ignora campos inyectados (responsable, rol, autor)", () => {
    const result = parseProducerCreate(form({ ...producer, clave: KEY, created_by: DIST, role: "admin", is_active: "true" }), "distributor");
    expect(result.ok && Object.keys(result.value).sort()).toEqual([
      "p_clave", "p_departamento", "p_distribuidor", "p_distrito", "p_documento", "p_finca", "p_latitud",
      "p_localidad", "p_longitud", "p_nombre", "p_provincia", "p_telefono",
    ]);
  });
});

describe("parseProducerEdit y parseProducerArchive", () => {
  it("la edición exige un id UUID y los mismos datos", () => {
    expect(parseProducerEdit(form({ ...producer, id: ID })).ok).toBe(true);
    expect(failure(parseProducerEdit(form({ ...producer, id: "x" })))).toMatch(/no es válido/);
    expect(failure(parseProducerEdit(form({ ...producer, id: ID, nombre: "" })))).toMatch(/Escribe/);
  });

  it("archivar acepta solo true/false", () => {
    expect(parseProducerArchive(form({ id: ID, archivar: "true" }))).toEqual({ ok: true, value: { p_id: ID, p_archivar: true } });
    expect(parseProducerArchive(form({ id: ID, archivar: "false" }))).toEqual({ ok: true, value: { p_id: ID, p_archivar: false } });
    expect(parseProducerArchive(form({ id: ID, archivar: "1" })).ok).toBe(false);
    expect(parseProducerArchive(form({ id: "x", archivar: "true" })).ok).toBe(false);
  });
});

describe("parseLot", () => {
  it("convierte la hora local de Lima a un instante con desplazamiento explícito", () => {
    const result = parseLot(form(lot), NOW);
    expect(result).toEqual({
      ok: true,
      value: {
        p_clave: KEY, p_productor: ID, p_variedad: "Caturra", p_proceso: "washed", p_cosecha: "2026-11-30",
        p_recibido_en: "2026-12-14T09:30:00-05:00", p_peso: "125.500", p_notas: null,
      },
    });
  });

  it("el peso viaja como texto exacto, sin convertirlo a número", () => {
    const result = parseLot(form({ ...lot, peso: "0010.250" }), NOW);
    expect(result.ok && result.value.p_peso).toBe("0010.250");
  });

  it.each([
    ["", /Escribe el peso/],
    ["0", /mayor que cero/],
    ["0.000", /mayor que cero/],
    ["-5", /punto decimal/],
    ["12,5", /punto decimal/],
    ["12.5555", /3 decimales/],
    ["1000000000", /9 enteros/],
    ["1e3", /punto decimal/],
    ["١٢٣", /punto decimal/],
    ["12.", /punto decimal/],
  ])("rechaza el peso %j", (peso, message) => {
    expect(failure(parseLot(form({ ...lot, peso }), NOW))).toMatch(message);
  });

  it("acepta el peso máximo y los decimales finales", () => {
    expect(parseLot(form({ ...lot, peso: "999999999.999" }), NOW).ok).toBe(true);
    expect(parseLot(form({ ...lot, peso: "5.500" }), NOW).ok).toBe(true);
  });

  it("valida proceso, variedad y productor", () => {
    expect(failure(parseLot(form({ ...lot, proceso: "tostado" }), NOW))).toMatch(/proceso/);
    expect(failure(parseLot(form({ ...lot, proceso: "" }), NOW))).toMatch(/proceso/);
    expect(failure(parseLot(form({ ...lot, variedad: " " }), NOW))).toMatch(/variedad/);
    expect(failure(parseLot(form({ ...lot, productor: "x" }), NOW))).toMatch(/productor/i);
    expect(failure(parseLot(form({ ...lot, clave: "x" }), NOW))).toMatch(/caducó/);
  });

  it("rechaza recepciones futuras, inexistentes o anteriores a 2000", () => {
    expect(failure(parseLot(form({ ...lot, recibido: "2026-12-14T12:01" }), NOW))).toMatch(/futuro/);
    expect(parseLot(form({ ...lot, recibido: "2026-12-14T12:00" }), NOW).ok).toBe(true);
    expect(failure(parseLot(form({ ...lot, recibido: "" }), NOW))).toMatch(/recepción/);
    expect(failure(parseLot(form({ ...lot, recibido: "2026-02-30T10:00" }), NOW))).toMatch(/recepción/);
    expect(failure(parseLot(form({ ...lot, recibido: "2026-12-14T24:00" }), NOW))).toMatch(/recepción/);
    expect(failure(parseLot(form({ ...lot, recibido: "1999-12-31T10:00" }), NOW))).toMatch(/recepción/);
    expect(failure(parseLot(form({ ...lot, recibido: "2026-12-14" }), NOW))).toMatch(/recepción/);
  });

  it("la cosecha es opcional, real y no posterior a la recepción", () => {
    expect(parseLot(form({ ...lot, cosecha: "" }), NOW).ok).toBe(true);
    expect(failure(parseLot(form({ ...lot, cosecha: "2026-13-01" }), NOW))).toMatch(/cosecha/);
    expect(failure(parseLot(form({ ...lot, cosecha: "1999-05-01" }), NOW))).toMatch(/cosecha/);
    expect(failure(parseLot(form({ ...lot, cosecha: "2026-12-15" }), NOW))).toMatch(/posterior/);
    expect(parseLot(form({ ...lot, cosecha: "2026-12-14" }), NOW).ok).toBe(true);
  });

  it("las notas admiten saltos de línea pero no otros caracteres de control", () => {
    expect(parseLot(form({ ...lot, notas: "Línea 1\nLínea 2" }), NOW).ok).toBe(true);
    expect(failure(parseLot(form({ ...lot, notas: "mal\u0000" }), NOW))).toMatch(/control/);
    expect(failure(parseLot(form({ ...lot, notas: "x".repeat(1001) }), NOW))).toMatch(/1000/);
  });

  it("ignora código, responsable, estado, precio y publicación enviados por el navegador", () => {
    const result = parseLot(form({ ...lot, codigo: "LT-X", distribuidor: DIST, estado: "archivado", precio: "9", publicado: "true" }), NOW);
    expect(result.ok && Object.keys(result.value).sort()).toEqual([
      "p_clave", "p_cosecha", "p_notas", "p_peso", "p_proceso", "p_productor", "p_recibido_en", "p_variedad",
    ]);
  });
});

describe("parseAssessment", () => {
  it("acepta una evaluación parcial y deja lo no medido como null", () => {
    expect(parseAssessment(form(assessment))).toEqual({
      ok: true,
      value: {
        p_clave: KEY, p_lote: ID, p_humedad: "11.5", p_defectos: null, p_puntaje: null,
        p_clasificacion: null, p_observaciones: null,
      },
    });
  });

  it("exige al menos un dato", () => {
    expect(failure(parseAssessment(form({ ...assessment, humedad: "" })))).toMatch(/al menos un dato/);
    expect(failure(parseAssessment(form({ ...assessment, humedad: "", observaciones: "   " })))).toMatch(/al menos un dato/);
  });

  it("el cero es un valor medido, distinto de «no medido»", () => {
    const result = parseAssessment(form({ ...assessment, humedad: "0" }));
    expect(result.ok && result.value.p_humedad).toBe("0");
  });

  it.each([
    ["humedad", "100.01", /no puede ser mayor que 100/],
    ["defectos", "101", /no puede ser mayor que 100/],
    ["puntaje", "1000", /3 enteros|no puede ser mayor/],
    ["humedad", "10.123", /2 decimales/],
    ["humedad", "-1", /punto decimal/],
    ["puntaje", "abc", /punto decimal/],
  ])("rechaza %s = %j", (field, bad, message) => {
    expect(failure(parseAssessment(form({ ...assessment, [field]: bad })))).toMatch(message);
  });

  it("acepta 100 con decimales en cero y rechaza texto demasiado largo", () => {
    expect(parseAssessment(form({ ...assessment, puntaje: "100.00" })).ok).toBe(true);
    expect(failure(parseAssessment(form({ ...assessment, clasificacion: "x".repeat(81) })))).toMatch(/80/);
    expect(failure(parseAssessment(form({ ...assessment, observaciones: "x".repeat(1001) })))).toMatch(/1000/);
  });

  it("exige lote y clave válidos e ignora el evaluador y la fecha del navegador", () => {
    expect(failure(parseAssessment(form({ ...assessment, lote: "x" })))).toMatch(/lote/);
    expect(failure(parseAssessment(form({ ...assessment, clave: "" })))).toMatch(/caducó/);
    const result = parseAssessment(form({ ...assessment, evaluador: DIST, fecha: "2020-01-01", certificado: "true" }));
    expect(result.ok && Object.keys(result.value).sort()).toEqual([
      "p_clasificacion", "p_clave", "p_defectos", "p_humedad", "p_lote", "p_observaciones", "p_puntaje",
    ]);
  });
});
