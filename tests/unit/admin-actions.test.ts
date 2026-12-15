import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cambiarActividad, cambiarRol, completarRegistro, invitarUsuario } from "@/app/panel/admin/usuarios/actions";
import { findAccount, inviteByEmail } from "@/lib/auth/invitations";
import { createActionClient, createClient } from "@/lib/supabase/server";
import { fakeClient, form, goodRow, USER_ID } from "./auth-support";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); },
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(), createActionClient: vi.fn() }));
vi.mock("@/lib/auth/invitations", () => ({ inviteByEmail: vi.fn(), findAccount: vi.fn() }));

const ADMIN = { ...goodRow, id: USER_ID, role: "admin" };
const TARGET = "00000000-0000-0000-0000-000000000007";
const account = (confirmed: boolean, email = "ana-auth@example.invalid") => ({ id: TARGET, email, confirmed });

function session(options: Parameters<typeof fakeClient>[0] = {}) {
  const fake = fakeClient({ row: ADMIN, ...options });
  vi.mocked(createClient).mockResolvedValue(fake.client as never);
  vi.mocked(createActionClient).mockResolvedValue(fake.client as never);
  return fake.client;
}
const open = () => vi.stubEnv("CAFETRACK_PROTECTED_ACCESS", "open");

const actions = {
  invitarUsuario: [invitarUsuario, { correo: "ana@example.invalid", nombre: "Ana", rol: "buyer" }],
  completarRegistro: [completarRegistro, { id: TARGET, nombre: "Ana", rol: "buyer" }],
  cambiarRol: [cambiarRol, { id: TARGET, rol: "buyer" }],
  cambiarActividad: [cambiarActividad, { id: TARGET, activo: "true" }],
} as const;

beforeEach(() => {
  vi.mocked(createClient).mockReset();
  vi.mocked(createActionClient).mockReset();
  vi.mocked(inviteByEmail).mockReset();
  vi.mocked(findAccount).mockReset();
  vi.mocked(revalidatePath).mockReset();
  vi.unstubAllEnvs();
});

describe.each(Object.entries(actions))("%s: autorización previa", (_name, [action, fields]) => {
  const run = () => action(null, form(fields));
  const untouched = () => {
    expect(inviteByEmail).not.toHaveBeenCalled();
    expect(findAccount).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  };

  it("con la compuerta cerrada no toca Auth ni la base", async () => {
    await expect(run()).rejects.toThrow("REDIRECT:/acceso-cerrado");
    expect(createClient).not.toHaveBeenCalled();
    expect(createActionClient).not.toHaveBeenCalled();
    untouched();
  });

  it("sin sesión redirige al acceso", async () => {
    open();
    const client = session({ claims: null });
    await expect(run()).rejects.toThrow("REDIRECT:/acceso");
    expect(client.rpc).not.toHaveBeenCalled();
    untouched();
  });

  it.each([["buyer", "/panel/comprador"], ["distributor", "/panel/distribuidor"]])("un %s no ejecuta la operación", async (role, home) => {
    open();
    const client = session({ row: { ...goodRow, role } });
    await expect(run()).rejects.toThrow(`REDIRECT:${home}`);
    expect(client.rpc).not.toHaveBeenCalled();
    untouched();
  });

  it("un administrador inactivo no ejecuta la operación", async () => {
    open();
    const client = session({ row: { ...ADMIN, is_active: false } });
    await expect(run()).rejects.toThrow("REDIRECT:/acceso");
    expect(client.rpc).not.toHaveBeenCalled();
    untouched();
  });
});

describe("invitarUsuario", () => {
  beforeEach(open);

  it("rechaza datos inválidos sin invitar", async () => {
    const client = session();
    for (const fields of [
      { correo: "no", nombre: "Ana", rol: "buyer" },
      { correo: "a@b.co", nombre: "", rol: "buyer" },
      { correo: "a@b.co", nombre: "Ana", rol: "superadmin" },
    ]) expect(await invitarUsuario(null, form(fields))).toEqual({ error: expect.any(String) });
    expect(inviteByEmail).not.toHaveBeenCalled();
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("invita y registra el perfil con el correo de Auth, el rol validado y la sesión del administrador", async () => {
    const client = session();
    vi.mocked(inviteByEmail).mockResolvedValue(account(false));
    const result = await invitarUsuario(null, form({
      correo: "Ana@Example.Invalid", nombre: " Ana Ficticia ", rol: "distributor",
      user_metadata: '{"role":"admin"}', role: "admin", is_active: "true", id: "00000000-0000-0000-0000-000000000001",
    }));
    expect(result).toEqual({ ok: expect.stringMatching(/Invitación enviada a ana-auth@example.invalid.*inactivo/) });
    expect(inviteByEmail).toHaveBeenCalledExactlyOnceWith("ana@example.invalid");
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith("registrar_perfil", {
      p_id: TARGET, p_nombre: "Ana Ficticia", p_email: "ana-auth@example.invalid", p_rol: "distributor",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/panel/admin/usuarios");
  });

  it("si Auth rechaza la invitación no registra ningún perfil", async () => {
    const client = session();
    vi.mocked(inviteByEmail).mockResolvedValue(null);
    expect(await invitarUsuario(null, form(actions.invitarUsuario[1]))).toEqual({ error: expect.stringMatching(/No se pudo enviar/) });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("si falta la clave secreta informa sin revelar configuración y no registra", async () => {
    const client = session();
    vi.mocked(inviteByEmail).mockRejectedValue(new Error("Falta la clave secreta de Supabase"));
    const result = await invitarUsuario(null, form(actions.invitarUsuario[1]));
    expect(result).toEqual({ error: expect.stringMatching(/no está disponible/) });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("si falla el registro tras invitar, indica cómo completarlo y no filtra mensajes de la base", async () => {
    session({ rpc: { error: { code: "42501", message: 'permission denied for table "profiles"' } } });
    vi.mocked(inviteByEmail).mockResolvedValue(account(false));
    const result = await invitarUsuario(null, form(actions.invitarUsuario[1]));
    expect(result).toEqual({ error: expect.stringMatching(/Invitación enviada, pero el perfil no se registró.*Cuentas sin perfil/) });
    expect(JSON.stringify(result)).not.toMatch(/permission|profiles"|42501/);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("completarRegistro", () => {
  beforeEach(open);

  it("rechaza identificadores inválidos y cuentas inexistentes sin escribir", async () => {
    const client = session();
    expect(await completarRegistro(null, form({ id: "x", nombre: "Ana", rol: "buyer" }))).toEqual({ error: expect.any(String) });
    expect(findAccount).not.toHaveBeenCalled();
    vi.mocked(findAccount).mockResolvedValue(null);
    expect(await completarRegistro(null, form(actions.completarRegistro[1]))).toEqual({ error: expect.stringMatching(/no existe/) });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("usa el correo de Auth y no el del formulario", async () => {
    const client = session();
    vi.mocked(findAccount).mockResolvedValue(account(true));
    const result = await completarRegistro(null, form({ ...actions.completarRegistro[1], correo: "otro@example.invalid", email: "otro@example.invalid" }));
    expect(result).toEqual({ ok: expect.stringMatching(/ana-auth@example.invalid/) });
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith("registrar_perfil", {
      p_id: TARGET, p_nombre: "Ana", p_email: "ana-auth@example.invalid", p_rol: "buyer",
    });
  });

  it("un reintento con otro rol que la base rechaza se informa sin detalles", async () => {
    session({ rpc: { error: { code: "42501", message: "insufficient_privilege" } } });
    vi.mocked(findAccount).mockResolvedValue(account(true));
    const result = await completarRegistro(null, form(actions.completarRegistro[1]));
    expect(result).toEqual({ error: expect.stringMatching(/rechazó/) });
  });
});

describe("cambiarRol", () => {
  beforeEach(open);

  it("rechaza roles fuera de la lista sin llamar a la base", async () => {
    const client = session();
    for (const rol of ["superadmin", "Admin", ""]) {
      expect(await cambiarRol(null, form({ id: TARGET, rol }))).toEqual({ error: expect.any(String) });
    }
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("llama solo a asignar_rol con el UUID y el rol, e informa de que la cuenta queda inactiva", async () => {
    const client = session();
    const result = await cambiarRol(null, form({ id: TARGET, rol: "admin", is_active: "true", role: "buyer" }));
    expect(result).toEqual({ ok: expect.stringMatching(/inactiva/) });
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith("asignar_rol", { p_id: TARGET, p_rol: "admin" });
    expect(revalidatePath).toHaveBeenCalledWith("/panel/admin/usuarios");
  });

  it("traduce los rechazos de la base sin exponer sus mensajes", async () => {
    for (const code of ["42501", "22023", "XX000"]) {
      session({ rpc: { error: { code, message: "detalle interno de la base" } } });
      const result = await cambiarRol(null, form({ id: TARGET, rol: "buyer" }));
      expect(result).toEqual({ error: expect.any(String) });
      expect(JSON.stringify(result)).not.toMatch(/detalle interno|XX000|42501/);
    }
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("cambiarActividad", () => {
  beforeEach(open);

  it("rechaza valores distintos de true y false", async () => {
    const client = session();
    expect(await cambiarActividad(null, form({ id: TARGET, activo: "yes" }))).toEqual({ error: expect.any(String) });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("no habilita una cuenta cuyo correo no está verificado ni una cuenta inexistente en Auth", async () => {
    const client = session();
    vi.mocked(findAccount).mockResolvedValueOnce(account(false)).mockResolvedValueOnce(null);
    expect(await cambiarActividad(null, form({ id: TARGET, activo: "true" }))).toEqual({ error: expect.stringMatching(/confirmó su correo/) });
    expect(await cambiarActividad(null, form({ id: TARGET, activo: "true" }))).toEqual({ error: expect.stringMatching(/confirmó su correo/) });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("habilita una cuenta con correo verificado", async () => {
    const client = session();
    vi.mocked(findAccount).mockResolvedValue(account(true));
    expect(await cambiarActividad(null, form({ id: TARGET, activo: "true" }))).toEqual({ ok: "Cuenta habilitada." });
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith("cambiar_actividad", { p_id: TARGET, p_activo: true });
  });

  it("inactivar no depende de Auth ni de la clave secreta", async () => {
    const client = session();
    expect(await cambiarActividad(null, form({ id: TARGET, activo: "false" }))).toEqual({ ok: expect.stringMatching(/inactivada/) });
    expect(findAccount).not.toHaveBeenCalled();
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith("cambiar_actividad", { p_id: TARGET, p_activo: false });
  });

  it("si falta la clave secreta no habilita ni escribe", async () => {
    const client = session();
    vi.mocked(findAccount).mockRejectedValue(new Error("Falta la clave secreta"));
    expect(await cambiarActividad(null, form({ id: TARGET, activo: "true" }))).toEqual({ error: expect.stringMatching(/no está disponible/) });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("una cuenta propia o el último administrador se rechazan por la base y no por la interfaz", async () => {
    session({ rpc: { error: { code: "42501", message: "insufficient_privilege" } } });
    vi.mocked(findAccount).mockResolvedValue(account(true));
    expect(await cambiarActividad(null, form({ id: USER_ID, activo: "false" }))).toEqual({
      error: expect.stringMatching(/propia cuenta.*último administrador/),
    });
  });
});
