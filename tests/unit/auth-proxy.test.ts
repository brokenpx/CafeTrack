import { createServerClient } from "@supabase/ssr";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { classify, handleRequest } from "@/lib/auth/proxy-handler";
import { config, proxy } from "@/proxy";

vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn() }));

type Adapter = {
  getAll: () => unknown;
  setAll: (updates: { name: string; value: string; options?: object }[], headers: Record<string, string>) => void;
};
const at = (path: string) => new NextRequest(`http://127.0.0.1:3210${path}`);
const isRedirect = (response: Response, to: string) =>
  response.status === 307 && new URL(response.headers.get("location") ?? "").pathname === to;
const passes = (response: Response) => response.headers.get("x-middleware-next") === "1";

function auth(getClaims: () => Promise<unknown>) {
  vi.mocked(createServerClient).mockImplementation(((_url: string, _key: string, options: { cookies: Adapter }) => {
    return { auth: { getClaims: async () => getClaims.call(options.cookies) } };
  }) as never);
}
const signedIn = async () => ({ data: { claims: { sub: "00000000-0000-0000-0000-000000000004" } }, error: null });
const signedOut = async () => ({ data: null, error: null });

beforeEach(() => {
  vi.mocked(createServerClient).mockReset();
  vi.unstubAllEnvs();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://cafetrack.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_prueba_ficticia");
});

describe("classify", () => {
  it("distingue rutas protegidas, acceso y el resto", () => {
    for (const path of ["/panel", "/panel/admin", "/panel/admin/usuarios", "/perfil", "/perfil/otra", "/auth/definir-contrasena"]) {
      expect(classify(path)).toBe("protected");
    }
    for (const path of ["/acceso", "/auth/confirmar"]) expect(classify(path)).toBe("login");
    for (const path of ["/", "/acceso-cerrado", "/paneles", "/perfiles", "/auth", "/auth/otra", "/icon.svg", "/finca.png"]) {
      expect(classify(path)).toBe("other");
    }
  });

  it("el proxy declara exactamente las rutas que gestiona", () => {
    expect(config.matcher).toEqual(["/panel/:path*", "/perfil/:path*", "/acceso", "/auth/confirmar", "/auth/definir-contrasena"]);
  });
});

describe("handleRequest con la compuerta cerrada", () => {
  it.each(["/panel", "/panel/admin", "/panel/admin/usuarios", "/perfil", "/acceso", "/auth/confirmar", "/auth/definir-contrasena"])("%s redirige a acceso-cerrado sin consultar a Supabase", async (path) => {
    auth(signedIn);
    const response = await handleRequest(at(path));
    expect(isRedirect(response, "/acceso-cerrado")).toBe(true);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(createServerClient).not.toHaveBeenCalled();
  });

  it("deja pasar la portada y los estáticos sin tocar nada", async () => {
    for (const path of ["/", "/icon.svg", "/acceso-cerrado"]) {
      expect(passes(await handleRequest(at(path)))).toBe(true);
    }
    expect(createServerClient).not.toHaveBeenCalled();
  });

  it("el proxy exportado delega en el manejador", async () => {
    expect(isRedirect(await proxy(at("/panel/admin")), "/acceso-cerrado")).toBe(true);
  });
});

describe("handleRequest con la compuerta abierta", () => {
  beforeEach(() => vi.stubEnv("CAFETRACK_PROTECTED_ACCESS", "open"));

  it("sin sesión envía las rutas protegidas al acceso", async () => {
    auth(signedOut);
    for (const path of ["/panel/admin", "/perfil", "/auth/definir-contrasena"]) {
      const response = await handleRequest(at(path));
      expect(isRedirect(response, "/acceso")).toBe(true);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
  });

  it("con sesión deja pasar con caché privada desactivada", async () => {
    auth(signedIn);
    const response = await handleRequest(at("/panel/comprador"));
    expect(passes(response)).toBe(true);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("la pantalla de acceso y el enlace de invitación no exigen sesión", async () => {
    auth(signedOut);
    for (const path of ["/acceso", "/auth/confirmar"]) {
      const response = await handleRequest(at(path));
      expect(passes(response)).toBe(true);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
  });

  it("trata un fallo de Auth como falta de sesión", async () => {
    auth(async () => { throw new Error("red"); });
    expect(isRedirect(await handleRequest(at("/perfil")), "/acceso")).toBe(true);
  });

  it("conserva las cookies renovadas y no deja que Supabase relaje la cabecera de caché", async () => {
    auth(async function (this: Adapter) {
      this.setAll([{ name: "sb-ficticia-auth-token", value: "renovada", options: { path: "/" } }], { "Cache-Control": "public, max-age=60" });
      return { data: null, error: null };
    });
    const redirect = await handleRequest(at("/panel/admin"));
    expect(isRedirect(redirect, "/acceso")).toBe(true);
    expect(redirect.headers.get("set-cookie")).toMatch(/sb-ficticia-auth-token=renovada/);
    expect(redirect.headers.get("cache-control")).toBe("private, no-store");

    auth(async function (this: Adapter) {
      this.setAll([{ name: "sb-ficticia-auth-token", value: "renovada", options: { path: "/" } }], { "Cache-Control": "public, max-age=60" });
      return { data: { claims: { sub: "00000000-0000-0000-0000-000000000004" } }, error: null };
    });
    const pass = await handleRequest(at("/panel/admin"));
    expect(passes(pass)).toBe(true);
    expect(pass.headers.get("set-cookie")).toMatch(/sb-ficticia-auth-token=renovada/);
    expect(pass.headers.get("cache-control")).toBe("private, no-store");
  });

  it("sin configuración válida de Supabase se cierra", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://inseguro.example.invalid");
    auth(signedIn);
    expect(isRedirect(await handleRequest(at("/panel/admin")), "/acceso-cerrado")).toBe(true);
    expect(createServerClient).not.toHaveBeenCalled();
  });
});
