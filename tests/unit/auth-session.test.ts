import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@/lib/supabase/server";
import { getActor, loadActor, requireActor, requireRole } from "@/lib/auth/session";
import { USER_ID, fakeClient, goodRow } from "./auth-support";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); },
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(), createActionClient: vi.fn() }));

type Client = Parameters<typeof loadActor>[0];
const asClient = (value: unknown) => value as Client;

describe("loadActor", () => {
  it("devuelve el actor de una sesión válida con perfil activo y consulta solo su fila", async () => {
    const { client, select, eq, from } = fakeClient();
    expect(await loadActor(asClient(client))).toEqual({
      id: USER_ID, email: "u4@example.invalid", fullName: "Perfil ficticio", phone: null, role: "buyer",
    });
    expect(from).toHaveBeenCalledWith("profiles");
    expect(select).toHaveBeenCalledWith("id, full_name, email, phone, role, is_active");
    expect(eq).toHaveBeenCalledWith("id", USER_ID);
  });

  it("toma el rol de profiles y no de user_metadata ni de app_metadata del token", async () => {
    const { client } = fakeClient({
      claims: { sub: USER_ID, user_metadata: { role: "admin", is_active: true }, app_metadata: { role: "admin" }, role: "admin" },
    });
    expect((await loadActor(asClient(client)))?.role).toBe("buyer");
  });

  it.each([
    ["sin sesión", { claims: null }],
    ["JWT sin identidad", { claims: {} }],
    ["error al validar el JWT", { claimsError: new Error("jwt") }],
    ["sujeto que no es UUID", { claims: { sub: "no-uuid" } }],
    ["usuario anónimo de Auth", { claims: { sub: USER_ID, is_anonymous: true } }],
    ["sesión revocada en Auth", { user: null, userError: new Error("session_not_found") }],
    ["Auth responde otro usuario", { user: { id: "00000000-0000-0000-0000-000000000005" } }],
    ["identidad sin perfil", { row: null }],
    ["error al leer el perfil", { rowError: new Error("denegado") }],
    ["perfil inactivo", { row: { ...goodRow, is_active: false } }],
    ["rol desconocido", { row: { ...goodRow, role: "superadmin" } }],
    ["perfil de otra identidad", { row: { ...goodRow, id: "00000000-0000-0000-0000-000000000005" } }],
  ])("deniega: %s", async (_name, options) => {
    const { client } = fakeClient(options);
    expect(await loadActor(asClient(client))).toBeNull();
  });

  it("deniega si Auth falla de forma inesperada", async () => {
    const { client } = fakeClient();
    client.auth.getClaims.mockRejectedValueOnce(new Error("red"));
    expect(await loadActor(asClient(client))).toBeNull();
  });

  it("no consulta el perfil sin haber validado antes la sesión en Auth", async () => {
    const { client, from } = fakeClient({ user: null, userError: new Error("session_not_found") });
    await loadActor(asClient(client));
    expect(from).not.toHaveBeenCalled();
  });
});

describe("getActor, requireActor y requireRole", () => {
  beforeEach(() => {
    vi.mocked(createClient).mockReset();
    vi.unstubAllEnvs();
  });

  it("getActor devuelve null si falta la configuración", async () => {
    vi.mocked(createClient).mockRejectedValue(new Error("Falta la URL"));
    expect(await getActor()).toBeNull();
  });

  it("con la compuerta cerrada redirige sin consultar a Supabase", async () => {
    await expect(requireActor()).rejects.toThrow("REDIRECT:/acceso-cerrado");
    await expect(requireRole("admin")).rejects.toThrow("REDIRECT:/acceso-cerrado");
    expect(createClient).not.toHaveBeenCalled();
  });

  it("con la compuerta abierta y sin sesión redirige al acceso", async () => {
    vi.stubEnv("CAFETRACK_PROTECTED_ACCESS", "open");
    vi.mocked(createClient).mockResolvedValue(fakeClient({ claims: null }).client as never);
    await expect(requireActor()).rejects.toThrow("REDIRECT:/acceso");
  });

  it("con sesión válida devuelve el actor y exige el rol", async () => {
    vi.stubEnv("CAFETRACK_PROTECTED_ACCESS", "open");
    vi.mocked(createClient).mockImplementation(async () => fakeClient().client as never);
    expect((await requireActor()).role).toBe("buyer");
    expect((await requireRole("buyer")).id).toBe(USER_ID);
    await expect(requireRole("admin")).rejects.toThrow("REDIRECT:/panel/comprador");
    await expect(requireRole("distributor")).rejects.toThrow("REDIRECT:/panel/comprador");
  });
});
