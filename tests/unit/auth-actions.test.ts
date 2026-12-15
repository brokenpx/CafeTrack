import { beforeEach, describe, expect, it, vi } from "vitest";
import { cerrarSesion, iniciarSesion } from "@/app/acceso/actions";
import { editarContacto } from "@/app/perfil/actions";
import { createActionClient, createClient } from "@/lib/supabase/server";
import { fakeClient, form, goodRow, USER_ID } from "./auth-support";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); },
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(), createActionClient: vi.fn() }));

const credentials = { correo: "u4@example.invalid", contrasena: "clave ficticia" };
const GENERIC = { error: "Correo o contraseña incorrectos." };

function use(client: ReturnType<typeof fakeClient>["client"]) {
  vi.mocked(createActionClient).mockResolvedValue(client as never);
  vi.mocked(createClient).mockResolvedValue(client as never);
}

beforeEach(() => {
  vi.mocked(createActionClient).mockReset();
  vi.mocked(createClient).mockReset();
  vi.unstubAllEnvs();
});

describe("iniciarSesion", () => {
  it("con la compuerta cerrada no toca a Supabase", async () => {
    await expect(iniciarSesion(null, form(credentials))).rejects.toThrow("REDIRECT:/acceso-cerrado");
    expect(createActionClient).not.toHaveBeenCalled();
  });

  describe("con la compuerta abierta", () => {
    beforeEach(() => vi.stubEnv("CAFETRACK_PROTECTED_ACCESS", "open"));

    it("rechaza un formulario inválido sin llamar a Auth", async () => {
      const { client } = fakeClient();
      use(client);
      expect(await iniciarSesion(null, form({ correo: "no", contrasena: "" }))).toEqual(GENERIC);
      expect(client.auth.signInWithPassword).not.toHaveBeenCalled();
    });

    it("da el mismo mensaje para credenciales incorrectas", async () => {
      const { client } = fakeClient({ signIn: { error: new Error("Invalid login credentials") } });
      use(client);
      expect(await iniciarSesion(null, form(credentials))).toEqual(GENERIC);
      expect(client.auth.signOut).not.toHaveBeenCalled();
    });

    it("avisa si Supabase no está configurado", async () => {
      vi.mocked(createActionClient).mockRejectedValue(new Error("Falta la URL"));
      expect(await iniciarSesion(null, form(credentials))).toEqual({ error: expect.stringMatching(/no está disponible/) });
    });

    it("cierra la sesión recién creada si el perfil no existe o está inactivo", async () => {
      for (const row of [null, { ...goodRow, is_active: false }]) {
        const { client } = fakeClient({ row });
        use(client);
        expect(await iniciarSesion(null, form(credentials))).toEqual({ error: expect.stringMatching(/no está habilitada/) });
        expect(client.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
      }
    });

    it("redirige al panel del rol del perfil", async () => {
      for (const [role, home] of [["buyer", "/panel/comprador"], ["distributor", "/panel/distribuidor"], ["admin", "/panel/admin"]]) {
        const { client } = fakeClient({ row: { ...goodRow, role } });
        use(client);
        await expect(iniciarSesion(null, form(credentials))).rejects.toThrow(`REDIRECT:${home}`);
      }
    });

    it("solo envía correo y contraseña a Auth y no usa el rol del formulario", async () => {
      const { client } = fakeClient();
      use(client);
      await expect(
        iniciarSesion(null, form({ ...credentials, role: "admin", is_active: "true", id: USER_ID })),
      ).rejects.toThrow("REDIRECT:/panel/comprador");
      expect(client.auth.signInWithPassword).toHaveBeenCalledWith({ email: "u4@example.invalid", password: "clave ficticia" });
    });
  });
});

describe("cerrarSesion", () => {
  it("con la compuerta cerrada no toca a Supabase", async () => {
    await expect(cerrarSesion()).rejects.toThrow("REDIRECT:/acceso-cerrado");
    expect(createActionClient).not.toHaveBeenCalled();
  });

  it("cierra solo la sesión local", async () => {
    vi.stubEnv("CAFETRACK_PROTECTED_ACCESS", "open");
    const { client } = fakeClient();
    use(client);
    await expect(cerrarSesion()).rejects.toThrow("REDIRECT:/acceso?aviso=cerrada");
    expect(client.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });

  it("redirige aunque Auth no responda", async () => {
    vi.stubEnv("CAFETRACK_PROTECTED_ACCESS", "open");
    vi.mocked(createActionClient).mockRejectedValue(new Error("sin configuración"));
    await expect(cerrarSesion()).rejects.toThrow("REDIRECT:/acceso?aviso=cerrada");
  });
});

describe("editarContacto", () => {
  const data = { nombre: "  Ana ficticia ", telefono: "999 111 222" };

  it("con la compuerta cerrada no toca a Supabase", async () => {
    await expect(editarContacto(null, form(data))).rejects.toThrow("REDIRECT:/acceso-cerrado");
    expect(createActionClient).not.toHaveBeenCalled();
  });

  describe("con la compuerta abierta", () => {
    beforeEach(() => vi.stubEnv("CAFETRACK_PROTECTED_ACCESS", "open"));

    it("sin sesión redirige al acceso y no escribe", async () => {
      const { client } = fakeClient({ claims: null });
      use(client);
      await expect(editarContacto(null, form(data))).rejects.toThrow("REDIRECT:/acceso");
      expect(client.rpc).not.toHaveBeenCalled();
    });

    it("con perfil inactivo no escribe", async () => {
      const { client } = fakeClient({ row: { ...goodRow, is_active: false } });
      use(client);
      await expect(editarContacto(null, form(data))).rejects.toThrow("REDIRECT:/acceso");
      expect(client.rpc).not.toHaveBeenCalled();
    });

    it("rechaza datos inválidos sin llamar a la base", async () => {
      const { client } = fakeClient();
      use(client);
      expect(await editarContacto(null, form({ nombre: " ", telefono: "" }))).toEqual({ error: expect.any(String) });
      expect(client.rpc).not.toHaveBeenCalled();
    });

    it("llama solo a editar_contacto con nombre y teléfono, ignorando role, is_active e id", async () => {
      const { client } = fakeClient();
      use(client);
      const injected = { ...data, role: "admin", is_active: "true", id: "00000000-0000-0000-0000-000000000001", p_id: "x" };
      await expect(editarContacto(null, form(injected))).rejects.toThrow("REDIRECT:/acceso?aviso=contacto");
      expect(client.rpc).toHaveBeenCalledExactlyOnceWith("editar_contacto", { p_nombre: "Ana ficticia", p_telefono: "999 111 222" });
      expect(client.from).toHaveBeenCalledTimes(1); // Solo la lectura del perfil de getActor, nunca una escritura directa.
      expect(client.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    });

    it("si la base rechaza, informa sin detalles internos y mantiene la sesión", async () => {
      const { client } = fakeClient({ rpc: { error: { code: "42501", message: "permission denied for table profiles" } } });
      use(client);
      const state = await editarContacto(null, form(data));
      expect(state).toEqual({ error: expect.stringMatching(/No se pudieron guardar/) });
      expect(JSON.stringify(state)).not.toMatch(/permission|profiles|42501/);
      expect(client.auth.signOut).not.toHaveBeenCalled();
    });
  });
});
