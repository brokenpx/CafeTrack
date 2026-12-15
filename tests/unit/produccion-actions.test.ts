import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { archivarProductor, crearProductor, editarProductor } from "@/app/panel/productores/actions";
import { evaluarLote, recibirLote } from "@/app/panel/lotes/actions";
import { createActionClient, createClient } from "@/lib/supabase/server";
import { fakeClient, form, goodRow, USER_ID } from "./auth-support";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); },
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(), createActionClient: vi.fn() }));

const KEY = "00000000-0000-4000-8000-0000000000a1";
const ID = "00000000-0000-4000-8000-0000000000b2";
const DIST = "00000000-0000-4000-8000-0000000000c3";
const OTHER = "00000000-0000-4000-8000-0000000000d4";

const ADMIN = { ...goodRow, id: USER_ID, role: "admin" };
const DISTRIBUTOR = { ...goodRow, id: USER_ID, role: "distributor" };

const producerFields = {
  nombre: "Productor ficticio", documento: "", telefono: "", departamento: "Junín", provincia: "Chanchamayo",
  distrito: "Perené", localidad: "Localidad ficticia", finca: "", latitud: "", longitud: "",
};
const lotFields = {
  clave: KEY, productor: ID, variedad: "Caturra", proceso: "washed", cosecha: "", recibido: "2026-01-10T09:30", peso: "125.500", notas: "",
};
const assessmentFields = { clave: KEY, lote: ID, humedad: "11.5", defectos: "", puntaje: "", clasificacion: "", observaciones: "" };

type Rpc = { data?: unknown; error?: { code?: string; message?: string } | null };

function session(row: unknown, rpc: Rpc = { data: null, error: null }) {
  const fake = fakeClient({ row });
  fake.client.rpc.mockImplementation((async () => ({ data: rpc.data ?? null, error: rpc.error ?? null })) as never);
  vi.mocked(createClient).mockResolvedValue(fake.client as never);
  vi.mocked(createActionClient).mockResolvedValue(fake.client as never);
  return fake.client;
}
const open = () => vi.stubEnv("CAFETRACK_PROTECTED_ACCESS", "open");

const actions = {
  crearProductor: [crearProductor, { ...producerFields, clave: KEY, distribuidor: DIST }],
  editarProductor: [editarProductor, { ...producerFields, id: ID }],
  archivarProductor: [archivarProductor, { id: ID, archivar: "true" }],
  recibirLote: [recibirLote, lotFields],
  evaluarLote: [evaluarLote, assessmentFields],
} as const;

beforeEach(() => {
  vi.mocked(createClient).mockReset();
  vi.mocked(createActionClient).mockReset();
  vi.mocked(revalidatePath).mockReset();
  vi.unstubAllEnvs();
});

describe.each(Object.entries(actions))("%s: autorización previa", (_name, [action, fields]) => {
  const run = () => action(null, form(fields));

  it("con la compuerta cerrada no toca la base", async () => {
    await expect(run()).rejects.toThrow("REDIRECT:/acceso-cerrado");
    expect(createClient).not.toHaveBeenCalled();
    expect(createActionClient).not.toHaveBeenCalled();
  });

  it("sin sesión redirige al acceso", async () => {
    open();
    const fake = fakeClient({ claims: null });
    vi.mocked(createClient).mockResolvedValue(fake.client as never);
    vi.mocked(createActionClient).mockResolvedValue(fake.client as never);
    await expect(run()).rejects.toThrow("REDIRECT:/acceso");
    expect(fake.client.rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("un comprador no ejecuta la operación", async () => {
    open();
    const client = session({ ...goodRow, role: "buyer" });
    await expect(run()).rejects.toThrow("REDIRECT:/panel/comprador");
    expect(client.rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("una cuenta inactiva no ejecuta la operación", async () => {
    open();
    const client = session({ ...DISTRIBUTOR, is_active: false });
    await expect(run()).rejects.toThrow("REDIRECT:/acceso");
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("crearProductor", () => {
  beforeEach(open);

  it("un distribuidor crea con la clave y nunca envía responsable (lo fija la sesión)", async () => {
    const client = session(DISTRIBUTOR, { data: ID });
    await expect(crearProductor(null, form({ ...producerFields, clave: KEY, distribuidor: OTHER })))
      .rejects.toThrow(`REDIRECT:/panel/productores/${ID}?creado=1`);
    expect(client.rpc).toHaveBeenCalledTimes(1);
    expect(client.rpc).toHaveBeenCalledWith("crear_productor", expect.objectContaining({
      p_clave: KEY, p_distribuidor: null, p_nombre: "Productor ficticio", p_documento: null, p_latitud: null,
    }));
    expect(revalidatePath).toHaveBeenCalledWith("/panel/productores");
  });

  it("la administración envía el distribuidor elegido", async () => {
    const client = session(ADMIN, { data: ID });
    await expect(crearProductor(null, form({ ...producerFields, clave: KEY, distribuidor: DIST }))).rejects.toThrow("REDIRECT:");
    expect(client.rpc).toHaveBeenCalledWith("crear_productor", expect.objectContaining({ p_distribuidor: DIST }));
  });

  it("datos inválidos no llegan a la base", async () => {
    const client = session(DISTRIBUTOR);
    expect(await crearProductor(null, form({ ...producerFields, clave: KEY, nombre: "" }))).toEqual({ error: expect.stringMatching(/Escribe/) });
    expect(await crearProductor(null, form({ ...producerFields }))).toEqual({ error: expect.stringMatching(/caducó/) });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("traduce el rechazo de la base sin exponer su mensaje", async () => {
    session(DISTRIBUTOR, { error: { code: "42501", message: "insufficient_privilege: tabla profiles" } });
    const result = await crearProductor(null, form({ ...producerFields, clave: KEY }));
    expect(result).toEqual({ error: expect.stringMatching(/permiso/) });
    expect(JSON.stringify(result)).not.toMatch(/profiles|insufficient/);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("una respuesta sin UUID es un error, no una redirección", async () => {
    session(DISTRIBUTOR, { data: "no-uuid" });
    expect(await crearProductor(null, form({ ...producerFields, clave: KEY }))).toEqual({ error: expect.stringMatching(/No se pudo/) });
  });

  it("un fallo de conexión se informa sin lanzar", async () => {
    const client = session(DISTRIBUTOR);
    client.rpc.mockImplementation((async () => { throw new Error("ECONNRESET db.interno:5432"); }) as never);
    const result = await crearProductor(null, form({ ...producerFields, clave: KEY }));
    expect(result).toEqual({ error: expect.stringMatching(/conectar/) });
    expect(JSON.stringify(result)).not.toMatch(/ECONNRESET|5432/);
  });
});

describe("editarProductor y archivarProductor", () => {
  beforeEach(open);

  it("editar envía el id y los datos, e ignora responsable y autor", async () => {
    const client = session(DISTRIBUTOR);
    const result = await editarProductor(null, form({ ...producerFields, id: ID, distribuidor: OTHER, created_by: OTHER }));
    expect(result).toEqual({ ok: expect.stringMatching(/guardados/) });
    expect(client.rpc).toHaveBeenCalledWith("editar_productor", expect.objectContaining({ p_id: ID, p_nombre: "Productor ficticio" }));
    const args = client.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(Object.keys(args[1])).not.toContain("p_distribuidor");
    expect(Object.keys(args[1])).not.toContain("p_clave");
    expect(revalidatePath).toHaveBeenCalledWith(`/panel/productores/${ID}`);
  });

  it("explica que con lotes solo se editan documento y teléfono", async () => {
    session(DISTRIBUTOR, { error: { code: "55000", message: "PRODUCTOR_CON_LOTES" } });
    expect(await editarProductor(null, form({ ...producerFields, id: ID }))).toEqual({ error: expect.stringMatching(/ya tiene lotes/) });
  });

  it("archiva y restaura con mensajes distintos", async () => {
    const client = session(DISTRIBUTOR);
    expect(await archivarProductor(null, form({ id: ID, archivar: "true" }))).toEqual({ ok: expect.stringMatching(/archivado/) });
    expect(client.rpc).toHaveBeenLastCalledWith("archivar_productor", { p_id: ID, p_archivar: true });
    expect(await archivarProductor(null, form({ id: ID, archivar: "false" }))).toEqual({ ok: expect.stringMatching(/restaurado/) });
    expect(client.rpc).toHaveBeenLastCalledWith("archivar_productor", { p_id: ID, p_archivar: false });
  });

  it("rechaza ids y valores inválidos sin llamar a la base", async () => {
    const client = session(DISTRIBUTOR);
    expect(await archivarProductor(null, form({ id: "x", archivar: "true" }))).toEqual({ error: expect.any(String) });
    expect(await archivarProductor(null, form({ id: ID, archivar: "quizá" }))).toEqual({ error: expect.any(String) });
    expect(await editarProductor(null, form({ ...producerFields, id: "x" }))).toEqual({ error: expect.any(String) });
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("recibirLote", () => {
  beforeEach(open);

  it("envía el peso como texto, la hora de Lima con desplazamiento y redirige al lote", async () => {
    const client = session(DISTRIBUTOR, { data: { id: ID, code: "LT-20260110-ABC234" } });
    await expect(recibirLote(null, form(lotFields))).rejects.toThrow(`REDIRECT:/panel/lotes/${ID}?creado=1`);
    expect(client.rpc).toHaveBeenCalledWith("recibir_lote", {
      p_clave: KEY, p_productor: ID, p_variedad: "Caturra", p_proceso: "washed", p_cosecha: null,
      p_recibido_en: "2026-01-10T09:30:00-05:00", p_peso: "125.500", p_notas: null,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/panel/lotes");
  });

  it("ignora código, responsable, precio y estado enviados por el navegador", async () => {
    const client = session(ADMIN, { data: { id: ID, code: "X" } });
    await expect(recibirLote(null, form({ ...lotFields, codigo: "LT-FALSO", distribuidor: OTHER, precio: "1", estado: "archivado" })))
      .rejects.toThrow("REDIRECT:");
    const args = (client.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>])[1];
    expect(Object.keys(args).sort()).toEqual([
      "p_clave", "p_cosecha", "p_notas", "p_peso", "p_proceso", "p_productor", "p_recibido_en", "p_variedad",
    ]);
  });

  it.each([
    ["peso cero", { peso: "0" }],
    ["peso con coma", { peso: "12,5" }],
    ["recepción futura", { recibido: "2999-01-01T00:00" }],
    ["proceso inválido", { proceso: "tostado" }],
    ["sin clave", { clave: "" }],
  ])("%s no llega a la base", async (_label, patch) => {
    const client = session(DISTRIBUTOR);
    expect(await recibirLote(null, form({ ...lotFields, ...patch }))).toEqual({ error: expect.any(String) });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: "55000", message: "PRODUCTOR_ARCHIVADO" }, /archivado/],
    [{ code: "55000", message: "DISTRIBUIDOR_INACTIVO" }, /inactivo/],
    [{ code: "55000", message: "CODIGO_NO_DISPONIBLE" }, /código del lote/],
    [{ code: "23505", message: "IDEMPOTENCIA_CONFLICTO" }, /ya se envió/],
    [{ code: "42501", message: "insufficient_privilege" }, /permiso/],
  ])("traduce %j", async (error, expected) => {
    session(DISTRIBUTOR, { error });
    expect(await recibirLote(null, form(lotFields))).toEqual({ error: expect.stringMatching(expected) });
  });

  it("una respuesta sin identificador del lote es un error", async () => {
    session(DISTRIBUTOR, { data: { code: "LT-1" } });
    expect(await recibirLote(null, form(lotFields))).toEqual({ error: expect.stringMatching(/No se pudo/) });
    session(DISTRIBUTOR, { data: null });
    expect(await recibirLote(null, form(lotFields))).toEqual({ error: expect.stringMatching(/No se pudo/) });
  });
});

describe("evaluarLote", () => {
  beforeEach(open);

  it("registra una evaluación parcial con lo no medido como null", async () => {
    const client = session(DISTRIBUTOR, { data: ID });
    expect(await evaluarLote(null, form(assessmentFields))).toEqual({ ok: expect.stringMatching(/Evaluación registrada/) });
    expect(client.rpc).toHaveBeenCalledWith("evaluar_lote", {
      p_clave: KEY, p_lote: ID, p_humedad: "11.5", p_defectos: null, p_puntaje: null, p_clasificacion: null, p_observaciones: null,
    });
    expect(revalidatePath).toHaveBeenCalledWith(`/panel/lotes/${ID}`);
  });

  it("ignora evaluador, fecha y certificación del navegador", async () => {
    const client = session(ADMIN, { data: ID });
    await evaluarLote(null, form({ ...assessmentFields, evaluador: OTHER, fecha: "2020-01-01", certificado: "true" }));
    const args = (client.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>])[1];
    expect(Object.keys(args).sort()).toEqual([
      "p_clasificacion", "p_clave", "p_defectos", "p_humedad", "p_lote", "p_observaciones", "p_puntaje",
    ]);
  });

  it("una evaluación vacía o fuera de rango no llega a la base", async () => {
    const client = session(DISTRIBUTOR);
    expect(await evaluarLote(null, form({ ...assessmentFields, humedad: "" }))).toEqual({ error: expect.stringMatching(/al menos un dato/) });
    expect(await evaluarLote(null, form({ ...assessmentFields, humedad: "100.5" }))).toEqual({ error: expect.stringMatching(/mayor que 100/) });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("un lote ajeno o inexistente se informa igual, sin distinguirlo", async () => {
    session(DISTRIBUTOR, { error: { code: "42501", message: "insufficient_privilege" } });
    expect(await evaluarLote(null, form(assessmentFields))).toEqual({ error: expect.stringMatching(/no existe/) });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
