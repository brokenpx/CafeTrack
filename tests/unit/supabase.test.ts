import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient as browserClient } from "@/lib/supabase/client";
import { createClient as serverClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";

vi.mock("server-only", () => ({}));
vi.mock("@supabase/ssr", { spy: true });
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [] }),
}));

// Dominio reservado y clave ficticia. Ninguna prueba debe salir a la red.
const url = "https://cafetrack.example.invalid";
const key = "sb_publishable_prueba_ficticia";
const urlName = "NEXT_PUBLIC_SUPABASE_URL";
const keyName = "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY";

describe("Configuración de Supabase", () => {
  beforeEach(() => {
    vi.stubEnv(urlName, url);
    vi.stubEnv(keyName, key);
  });

  it.each([urlName, keyName])("detecta la ausencia de %s", (name) => {
    vi.stubEnv(name, undefined);
    expect(getSupabaseConfig).toThrow(/Falta/);
  });

  it.each([
    "invalida",
    "http://example.invalid",
    "https://user:password@example.invalid",
    "https://example.invalid/?dato=privado",
    "https://example.invalid/rest/v1",
  ])("rechaza un origen inseguro o mal formado (%s)", (invalid) => {
    vi.stubEnv(urlName, invalid);
    expect(getSupabaseConfig).toThrow(/URL de Supabase/);
  });

  it("permite desarrollo por HTTP en la máquina local", () => {
    vi.stubEnv(urlName, "http://127.0.0.1:54321/");
    expect(getSupabaseConfig()).toEqual({ url: "http://127.0.0.1:54321", key });
  });

  it("rechaza una clave no publicable sin incluir su contenido en el error", () => {
    const invalid = "sb_secret_valor_ficticio";
    vi.stubEnv(keyName, invalid);
    expect(getSupabaseConfig).toThrow(/clave publicable/);
    expect(getSupabaseConfig).not.toThrow(invalid);
  });
});

describe("Clientes de Supabase con configuración ficticia", () => {
  const fetchMock = vi.fn(() => { throw new Error("Solicitud de red inesperada"); });

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv(urlName, url);
    vi.stubEnv(keyName, key);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("crea el cliente de navegador con el origen configurado", () => {
    const client = browserClient();
    const { data } = client.storage.from("ficticio").getPublicUrl("prueba");
    expect(new URL(data.publicUrl).origin).toBe(url);
  });

  it("crea un cliente distinto por petición al servidor", async () => {
    const first = await serverClient();
    const second = await serverClient();
    expect(second).not.toBe(first);
    expect(vi.mocked(createServerClient).mock.lastCall?.[2].cookies).not.toHaveProperty("setAll");
    for (const client of [first, second]) {
      const { data } = client.storage.from("ficticio").getPublicUrl("prueba");
      expect(new URL(data.publicUrl).origin).toBe(url);
    }
  });

  it("escribe las cookies y las cabeceras de caché solo en la respuesta indicada", async () => {
    const response = new NextResponse();
    await serverClient(response);
    const adapter = vi.mocked(createServerClient).mock.lastCall?.[2].cookies;
    expect(await adapter?.getAll()).toEqual([]);
    await adapter?.setAll?.(
      [{ name: "ficticia", value: "prueba", options: { path: "/", secure: true } }],
      { "Cache-Control": "private, no-store" },
    );
    expect(response.cookies.get("ficticia")).toMatchObject({ value: "prueba", secure: true });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
