import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { findAccount, inviteByEmail, listUnregistered, toAccount } from "@/lib/auth/invitations";
import { parseActivity, parseInvite, parsePassword, parseRegistration, parseRoleChange } from "@/lib/auth/validation";
import { createAdminClient, getSupabaseSecretKey } from "@/lib/supabase/admin";
import { form } from "./auth-support";

vi.mock("server-only", () => ({}));
vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn() }));

const secret = "sb_secret_clave_ficticia";
const ID = "00000000-0000-0000-0000-000000000007";
const OTHER = "00000000-0000-0000-0000-000000000008";

function stubEnv(value: string | null = secret) {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://cafetrack.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_prueba_ficticia");
  vi.stubEnv("SUPABASE_SECRET_KEY", value ?? undefined);
}

function admin(overrides: Record<string, unknown> = {}) {
  const api = {
    inviteUserByEmail: vi.fn(async () => ({ data: { user: { id: ID, email: "Ana@Example.Invalid", email_confirmed_at: null } }, error: null })),
    getUserById: vi.fn(async () => ({ data: { user: { id: ID, email: "ana@example.invalid", email_confirmed_at: "2026-12-14T10:00:00Z" } }, error: null })),
    listUsers: vi.fn(async () => ({ data: { users: [] }, error: null })),
    ...overrides,
  };
  vi.mocked(createClient).mockReturnValue({ auth: { admin: api } } as never);
  return api;
}

beforeEach(() => {
  vi.mocked(createClient).mockReset();
  vi.unstubAllEnvs();
  stubEnv();
});

describe("Clave secreta de Supabase", () => {
  it("exige la variable y el prefijo sb_secret_ sin repetir su valor en el error", () => {
    expect(getSupabaseSecretKey()).toBe(secret);
    stubEnv(null);
    expect(getSupabaseSecretKey).toThrow(/Falta la clave secreta/);
    stubEnv("   ");
    expect(getSupabaseSecretKey).toThrow(/Falta la clave secreta/);
    const invalid = "sb_publishable_no_es_secreta";
    stubEnv(invalid);
    expect(getSupabaseSecretKey).toThrow(/sb_secret_/);
    expect(getSupabaseSecretKey).not.toThrow(invalid);
  });

  it("crea un cliente administrativo sin sesión persistente ni renovación", () => {
    createAdminClient();
    expect(createClient).toHaveBeenCalledExactlyOnceWith("https://cafetrack.example.invalid", secret, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  });

  it("no crea el cliente sin clave o con una URL insegura", () => {
    stubEnv(null);
    expect(createAdminClient).toThrow();
    stubEnv();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://inseguro.example.invalid");
    expect(createAdminClient).toThrow(/URL de Supabase/);
    expect(createClient).not.toHaveBeenCalled();
  });
});

describe("Cuentas de Auth", () => {
  it("normaliza y descarta cuentas inválidas o anónimas", () => {
    expect(toAccount({ id: ID, email: " Ana@Example.Invalid ", email_confirmed_at: "2026-12-14" })).toEqual({
      id: ID, email: "ana@example.invalid", confirmed: true,
    });
    expect(toAccount({ id: ID, email: "a@b.co", email_confirmed_at: null })?.confirmed).toBe(false);
    expect(toAccount({ id: ID, email: "a@b.co", email_confirmed_at: "" })?.confirmed).toBe(false);
    for (const user of [null, undefined, {}, { id: "x", email: "a@b.co" }, { id: ID }, { id: ID, email: "  " },
      { id: ID, email: "a@b.co", is_anonymous: true }]) {
      expect(toAccount(user as never)).toBeNull();
    }
  });

  it("invita solo con el correo: sin rol, sin datos y sin destino de redirección", async () => {
    const api = admin();
    expect(await inviteByEmail("ana@example.invalid")).toEqual({ id: ID, email: "ana@example.invalid", confirmed: false });
    expect(api.inviteUserByEmail).toHaveBeenCalledExactlyOnceWith("ana@example.invalid");
  });

  it("devuelve null si Auth rechaza la invitación o la búsqueda", async () => {
    admin({ inviteUserByEmail: vi.fn(async () => ({ data: { user: null }, error: new Error("email_exists") })) });
    expect(await inviteByEmail("ana@example.invalid")).toBeNull();
    admin({ getUserById: vi.fn(async () => ({ data: { user: null }, error: new Error("not_found") })) });
    expect(await findAccount(ID)).toBeNull();
  });

  it("busca por UUID válido y no consulta Auth con otro valor", async () => {
    const api = admin();
    expect(await findAccount("no-uuid")).toBeNull();
    expect(api.getUserById).not.toHaveBeenCalled();
    expect((await findAccount(ID))?.confirmed).toBe(true);
    expect(api.getUserById).toHaveBeenCalledExactlyOnceWith(ID);
  });

  it("lista solo cuentas sin perfil y pagina hasta agotar los resultados", async () => {
    const page = (ids: string[]) => ({ data: { users: ids.map((id) => ({ id, email: `${id.slice(-2)}@example.invalid` })) }, error: null });
    const full = Array.from({ length: 100 }, (_, i) => `00000000-0000-0000-0000-${String(1000 + i).padStart(12, "0")}`);
    const listUsers = vi.fn()
      .mockResolvedValueOnce(page(full))
      .mockResolvedValueOnce(page([ID, OTHER]));
    admin({ listUsers });
    const found = await listUnregistered(new Set([...full, OTHER]));
    expect(found?.map((account) => account.id)).toEqual([ID]);
    expect(listUsers).toHaveBeenCalledTimes(2);
    expect(listUsers).toHaveBeenNthCalledWith(1, { page: 1, perPage: 100 });
  });

  it("devuelve null si Auth falla al listar", async () => {
    admin({ listUsers: vi.fn(async () => ({ data: { users: [] }, error: new Error("fallo") })) });
    expect(await listUnregistered(new Set())).toBeNull();
  });
});

describe("Validación de administración", () => {
  it("la invitación normaliza y valida el rol contra la lista cerrada", () => {
    expect(parseInvite(form({ correo: " Ana@Example.Invalid ", nombre: " Ana ", rol: "distributor" }))).toEqual({
      ok: true, value: { email: "ana@example.invalid", nombre: "Ana", rol: "distributor" },
    });
    const invalid: Record<string, string>[] = [
      { correo: "ana", nombre: "Ana", rol: "buyer" },
      { correo: "a@b.co", nombre: " ", rol: "buyer" },
      { correo: "a@b.co", nombre: "n".repeat(121), rol: "buyer" },
      { correo: "a@b.co", nombre: "Ana", rol: "superadmin" },
      { correo: "a@b.co", nombre: "Ana", rol: "" },
      { correo: "a@b.co", nombre: "Ana" },
    ];
    for (const fields of invalid) expect(parseInvite(form(fields)).ok).toBe(false);
  });

  it("registro, cambio de rol y actividad exigen UUID y valores exactos", () => {
    expect(parseRegistration(form({ id: ID, nombre: "Ana", rol: "buyer" })).ok).toBe(true);
    expect(parseRegistration(form({ id: "x", nombre: "Ana", rol: "buyer" })).ok).toBe(false);
    expect(parseRoleChange(form({ id: ID, rol: "admin" }))).toEqual({ ok: true, value: { id: ID, rol: "admin" } });
    expect(parseRoleChange(form({ id: ID, rol: "Admin" })).ok).toBe(false);
    expect(parseActivity(form({ id: ID, activo: "true" }))).toEqual({ ok: true, value: { id: ID, activo: true } });
    expect(parseActivity(form({ id: ID, activo: "false" }))).toEqual({ ok: true, value: { id: ID, activo: false } });
    for (const activo of ["yes", "1", "TRUE", ""]) expect(parseActivity(form({ id: ID, activo })).ok).toBe(false);
  });

  it("la contraseña exige 12 a 72 caracteres y confirmación idéntica sin repetirla en el error", () => {
    const strong = "clave-ficticia-larga";
    expect(parsePassword(form({ contrasena: strong, confirmacion: strong }))).toEqual({ ok: true, value: { password: strong } });
    const weak: Record<string, string>[] = [
      { contrasena: "corta", confirmacion: "corta" },
      { contrasena: "x".repeat(73), confirmacion: "x".repeat(73) },
      { contrasena: strong, confirmacion: strong + "!" },
      {},
    ];
    for (const fields of weak) {
      const parsed = parsePassword(form(fields));
      expect(parsed.ok).toBe(false);
      expect(JSON.stringify(parsed)).not.toContain(strong);
    }
  });
});
