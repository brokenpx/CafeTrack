import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ajustarInventario, registrarMerma } from "@/app/panel/inventario/actions";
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
const LOT = "00000000-0000-4000-8000-0000000000b2";
const OTHER = "00000000-0000-4000-8000-0000000000d4";

const ADMIN = { ...goodRow, id: USER_ID, role: "admin" };
const DISTRIBUTOR = { ...goodRow, id: USER_ID, role: "distributor" };

const adjustment = { clave: KEY, lote: LOT, sentido: "salida", cantidad: "12.500", motivo: "Conteo físico ficticio" };
const loss = { clave: KEY, lote: LOT, cantidad: "10", motivo: "Humedad en bodega ficticia" };

type Rpc = { data?: unknown; error?: { code?: string; message?: string } | null };

function session(row: unknown, rpc: Rpc = { data: OTHER }) {
  const fake = fakeClient({ row });
  fake.client.rpc.mockImplementation((async () => ({ data: rpc.data ?? null, error: rpc.error ?? null })) as never);
  vi.mocked(createClient).mockResolvedValue(fake.client as never);
  vi.mocked(createActionClient).mockResolvedValue(fake.client as never);
  return fake.client;
}
const open = () => vi.stubEnv("CAFETRACK_PROTECTED_ACCESS", "open");

const actions = { ajustarInventario: [ajustarInventario, adjustment], registrarMerma: [registrarMerma, loss] } as const;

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
  });

  it("un distribuidor no ajusta: solo la administración", async () => {
    open();
    const client = session(DISTRIBUTOR);
    await expect(run()).rejects.toThrow("REDIRECT:/panel/distribuidor");
    expect(client.rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("un comprador no ajusta", async () => {
    open();
    const client = session({ ...goodRow, role: "buyer" });
    await expect(run()).rejects.toThrow("REDIRECT:/panel/comprador");
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("una cuenta inactiva no ajusta", async () => {
    open();
    const client = session({ ...ADMIN, is_active: false });
    await expect(run()).rejects.toThrow("REDIRECT:/acceso");
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("ajustarInventario", () => {
  beforeEach(open);

  it("envía el sentido, los kg como texto y el motivo; revalida lo que cambia", async () => {
    const client = session(ADMIN);
    expect(await ajustarInventario(null, form(adjustment))).toEqual({ ok: expect.stringMatching(/Ajuste registrado/) });
    expect(client.rpc).toHaveBeenCalledTimes(1);
    expect(client.rpc).toHaveBeenCalledWith("ajustar_inventario", {
      p_clave: KEY, p_lote: LOT, p_sentido: "salida", p_cantidad: "12.500", p_motivo: "Conteo físico ficticio",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/panel/inventario");
    expect(revalidatePath).toHaveBeenCalledWith(`/panel/inventario/${LOT}`);
    expect(revalidatePath).toHaveBeenCalledWith(`/panel/lotes/${LOT}`);
  });

  it("ignora tipo de movimiento, merma, responsable, saldo y precio del navegador", async () => {
    const client = session(ADMIN);
    await ajustarInventario(null, form({
      ...adjustment, tipo: "dispatch", merma: "true", is_loss: "true", responsable: OTHER, performed_by: OTHER,
      saldo: "999999", precio: "1", rol: "admin", pedido: OTHER,
    }));
    const args = (client.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>])[1];
    expect(Object.keys(args).sort()).toEqual(["p_cantidad", "p_clave", "p_lote", "p_motivo", "p_sentido"]);
  });

  it.each([
    ["sin motivo", { motivo: "" }],
    ["motivo en blanco", { motivo: "   " }],
    ["cantidad cero", { cantidad: "0" }],
    ["cantidad con coma", { cantidad: "12,5" }],
    ["cantidad negativa", { cantidad: "-1" }],
    ["cuatro decimales", { cantidad: "1.2345" }],
    ["sentido inválido", { sentido: "adjustment_in" }],
    ["sin sentido", { sentido: "" }],
    ["lote inválido", { lote: "x" }],
    ["sin clave", { clave: "" }],
  ])("%s no llega a la base", async (_label, patch) => {
    const client = session(ADMIN);
    expect(await ajustarInventario(null, form({ ...adjustment, ...patch }))).toEqual({ error: expect.any(String) });
    expect(client.rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: "55000", message: "STOCK_INSUFICIENTE" }, /kg disponibles/],
    [{ code: "55000", message: "STOCK_EXCEDIDO" }, /999 999 999\.999/],
    [{ code: "55000", message: "STOCK_INCOHERENTE" }, /saldo inválido/],
    [{ code: "23505", message: "IDEMPOTENCIA_CONFLICTO" }, /ya se envió/],
    [{ code: "42501", message: "insufficient_privilege" }, /permiso/],
    [{ code: "22023", message: "invalid_parameter_value" }, /no son válidos/],
  ])("traduce %j sin exponer el mensaje interno", async (error, expected) => {
    session(ADMIN, { error });
    const result = await ajustarInventario(null, form(adjustment));
    expect(result).toEqual({ error: expect.stringMatching(expected) });
    expect(JSON.stringify(result)).not.toMatch(/insufficient_privilege|invalid_parameter_value|STOCK_/);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("un fallo de conexión se informa sin lanzar ni exponer detalles", async () => {
    const client = session(ADMIN);
    client.rpc.mockImplementation((async () => { throw new Error("ECONNRESET db.interno:5432"); }) as never);
    const result = await ajustarInventario(null, form(adjustment));
    expect(result).toEqual({ error: expect.stringMatching(/conectar/) });
    expect(JSON.stringify(result)).not.toMatch(/ECONNRESET|5432/);
  });
});

describe("registrarMerma", () => {
  beforeEach(open);

  it("llama a la operación de merma sin sentido: la base fija tipo y marca", async () => {
    const client = session(ADMIN);
    expect(await registrarMerma(null, form(loss))).toEqual({ ok: expect.stringMatching(/Merma registrada/) });
    expect(client.rpc).toHaveBeenCalledWith("registrar_merma", {
      p_clave: KEY, p_lote: LOT, p_cantidad: "10", p_motivo: "Humedad en bodega ficticia",
    });
    expect(revalidatePath).toHaveBeenCalledWith(`/panel/inventario/${LOT}`);
  });

  it("no acepta un sentido enviado por el navegador", async () => {
    const client = session(ADMIN);
    await registrarMerma(null, form({ ...loss, sentido: "entrada" }));
    const args = (client.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>])[1];
    expect(Object.keys(args)).not.toContain("p_sentido");
  });

  it.each([
    ["sin motivo", { motivo: "" }],
    ["cantidad cero", { cantidad: "0.000" }],
    ["cantidad con notación científica", { cantidad: "1e2" }],
    ["demasiados enteros", { cantidad: "1000000000" }],
  ])("%s no llega a la base", async (_label, patch) => {
    const client = session(ADMIN);
    expect(await registrarMerma(null, form({ ...loss, ...patch }))).toEqual({ error: expect.any(String) });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("la merma por encima de lo disponible se explica sin números internos", async () => {
    session(ADMIN, { error: { code: "55000", message: "STOCK_INSUFICIENTE" } });
    expect(await registrarMerma(null, form(loss))).toEqual({ error: expect.stringMatching(/reservado en pedidos/) });
  });
});
