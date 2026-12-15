import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { definirContrasena } from "@/app/auth/definir-contrasena/actions";
import { GET } from "@/app/auth/confirmar/route";
import { createActionClient } from "@/lib/supabase/server";
import { fakeClient, form } from "./auth-support";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); },
}));
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), connection: async () => {} }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(), createActionClient: vi.fn() }));

const at = (query: string) => new NextRequest(`http://127.0.0.1:3210/auth/confirmar${query}`);
const use = (options: Parameters<typeof fakeClient>[0] = {}) => {
  const { client } = fakeClient(options);
  vi.mocked(createActionClient).mockResolvedValue(client as never);
  return client;
};

beforeEach(() => {
  vi.mocked(createActionClient).mockReset();
  vi.unstubAllEnvs();
});

describe("Enlace de invitación (/auth/confirmar)", () => {
  it("con la compuerta cerrada no verifica nada", async () => {
    await expect(GET(at("?token_hash=abc&type=invite"))).rejects.toThrow("REDIRECT:/acceso-cerrado");
    expect(createActionClient).not.toHaveBeenCalled();
  });

  describe("con la compuerta abierta", () => {
    beforeEach(() => vi.stubEnv("CAFETRACK_PROTECTED_ACCESS", "open"));

    it("verifica una invitación y envía a definir la contraseña, con destino fijo", async () => {
      const client = use();
      await expect(GET(at("?token_hash=abc123&type=invite&next=https://malo.example.invalid&redirect_to=/panel/admin")))
        .rejects.toThrow("REDIRECT:/auth/definir-contrasena");
      expect(client.auth.verifyOtp).toHaveBeenCalledExactlyOnceWith({ type: "invite", token_hash: "abc123" });
    });

    it.each([
      ["sin token", "?type=invite"],
      ["sin tipo", "?token_hash=abc"],
      ["tipo recovery", "?token_hash=abc&type=recovery"],
      ["tipo magiclink", "?token_hash=abc&type=magiclink"],
      ["tipo email", "?token_hash=abc&type=email"],
      ["token enorme", `?token_hash=${"a".repeat(513)}&type=invite`],
      ["sin parámetros", ""],
    ])("rechaza sin llamar a Auth: %s", async (_name, query) => {
      const client = use();
      await expect(GET(at(query))).rejects.toThrow("REDIRECT:/acceso?aviso=enlace");
      expect(client.auth.verifyOtp).not.toHaveBeenCalled();
    });

    it("un token inválido o vencido lleva al aviso sin detalles", async () => {
      use({ verify: { error: new Error("Token has expired or is invalid") } });
      await expect(GET(at("?token_hash=abc&type=invite"))).rejects.toThrow("REDIRECT:/acceso?aviso=enlace");
    });

    it("un fallo de configuración también lleva al aviso", async () => {
      vi.mocked(createActionClient).mockRejectedValue(new Error("Falta la URL"));
      await expect(GET(at("?token_hash=abc&type=invite"))).rejects.toThrow("REDIRECT:/acceso?aviso=enlace");
    });
  });
});

describe("definirContrasena", () => {
  const strong = "clave-ficticia-larga";
  const valid = { contrasena: strong, confirmacion: strong };

  it("con la compuerta cerrada no toca Auth", async () => {
    await expect(definirContrasena(null, form(valid))).rejects.toThrow("REDIRECT:/acceso-cerrado");
    expect(createActionClient).not.toHaveBeenCalled();
  });

  describe("con la compuerta abierta", () => {
    beforeEach(() => vi.stubEnv("CAFETRACK_PROTECTED_ACCESS", "open"));

    it("sin la sesión de la invitación redirige al aviso y no cambia nada", async () => {
      const client = use({ user: null, userError: new Error("sin sesión") });
      await expect(definirContrasena(null, form(valid))).rejects.toThrow("REDIRECT:/acceso?aviso=enlace");
      expect(client.auth.updateUser).not.toHaveBeenCalled();
    });

    it("rechaza contraseñas débiles o distintas sin llamar a Auth ni repetirlas", async () => {
      const client = use();
      for (const fields of [{ contrasena: "corta", confirmacion: "corta" }, { contrasena: strong, confirmacion: "otra-distinta-larga" }]) {
        const state = await definirContrasena(null, form(fields));
        expect(state).toEqual({ error: expect.any(String) });
        expect(JSON.stringify(state)).not.toContain(strong);
      }
      expect(client.auth.updateUser).not.toHaveBeenCalled();
    });

    it("define la contraseña, cierra la sesión local y exige entrar con ella", async () => {
      const client = use();
      await expect(definirContrasena(null, form({ ...valid, role: "admin", is_active: "true" }))).rejects.toThrow("REDIRECT:/acceso?aviso=clave");
      expect(client.auth.updateUser).toHaveBeenCalledExactlyOnceWith({ password: strong });
      expect(client.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    });

    it("si Auth la rechaza, informa sin repetir la contraseña y mantiene la sesión", async () => {
      const client = use({ update: { error: new Error("Password is known to be weak") } });
      const state = await definirContrasena(null, form(valid));
      expect(state).toEqual({ error: expect.stringMatching(/No se pudo definir/) });
      expect(JSON.stringify(state)).not.toMatch(/weak|clave-ficticia/);
      expect(client.auth.signOut).not.toHaveBeenCalled();
    });
  });
});
