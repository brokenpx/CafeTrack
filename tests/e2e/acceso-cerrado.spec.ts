import { expect, test } from "@playwright/test";

// La compuerta está cerrada (S22 bloqueada): ninguna ruta privada muestra datos ni formularios.
const protectedPaths = [
  "/panel", "/panel/admin", "/panel/admin/usuarios", "/panel/distribuidor", "/panel/comprador", "/perfil", "/acceso",
  "/auth/definir-contrasena", "/auth/confirmar?token_hash=ficticio&type=invite",
  // Fase 3: productores, lotes y calidad (identificadores ficticios).
  "/panel/productores", "/panel/productores/nuevo", "/panel/productores/00000000-0000-4000-8000-0000000000b2",
  "/panel/lotes", "/panel/lotes/nuevo", "/panel/lotes/00000000-0000-4000-8000-0000000000d4",
  "/panel/lotes/nuevo?productor=00000000-0000-4000-8000-0000000000b2", "/panel/lotes/no-es-un-uuid",
  // Fase 4: inventario, saldos, ajustes y mermas (identificadores ficticios).
  "/panel/inventario", "/panel/inventario/00000000-0000-4000-8000-0000000000d4", "/panel/inventario/no-es-un-uuid",
];

for (const path of protectedPaths) {
  test(`${path} lleva a la pantalla de acceso no disponible`, async ({ page }) => {
    const external: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.protocol.startsWith("http") && url.hostname !== "127.0.0.1") external.push(url.hostname);
    });

    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/acceso-cerrado$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/acceso a cuentas no está disponible/);
    await expect(page.locator("input, textarea, select, form")).toHaveCount(0);
    await expect(page.getByText(/@|rol:|Hola,|invitación|contraseña/i)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(external).toEqual([]);
  });
}

test("la respuesta privada no se almacena en caché", async ({ request }) => {
  const response = await request.get("/panel/admin", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(new URL(response.headers()["location"], "http://127.0.0.1:3210").pathname).toBe("/acceso-cerrado");
  expect(response.headers()["cache-control"]).toBe("private, no-store");
});

test("la portada sigue pública y con enlace de vuelta desde el aviso", async ({ page }) => {
  expect((await page.goto("/"))?.status()).toBe(200);
  await page.goto("/acceso-cerrado");
  await page.getByRole("link", { name: "Volver a la portada" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Del origen a\s*la entrega/);
});
