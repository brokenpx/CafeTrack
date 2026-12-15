import { expect, test } from "@playwright/test";

test("portada en español con ilustración local y sin desplazamiento lateral", async ({ page }) => {
  const external: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && url.hostname !== "127.0.0.1") {
      external.push(url.hostname);
    }
  });

  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("lang", "es-PE");
  await expect(page).toHaveTitle(/CaféTrack/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Del origen a\s*la entrega/);
  const image = page.getByRole("img", { name: /finca cafetera/ });
  await expect(image).toBeVisible();
  await image.evaluate((element: HTMLImageElement) => element.decode());
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test("el enlace del recorrido lleva a las cuatro etapas", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Explorar el recorrido" }).click();
  await expect(page).toHaveURL(/#recorrido$/);
  const section = page.getByRole("region", { name: "El recorrido de un lote" });
  await expect(section).toBeInViewport();
  await expect(section.getByRole("heading", { level: 3 })).toHaveText([
    "Origen", "Calidad", "Inventario", "Entrega",
  ]);
});

test("el diálogo informa del alcance y devuelve el foco al cerrar", async ({ page }) => {
  await page.goto("/");
  const opener = page.getByRole("button", { name: "Sobre CaféTrack" });
  const dialog = page.getByRole("dialog", { name: "Sobre CaféTrack" });
  await opener.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("proyecto universitario");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();
  await opener.press("Enter");
  await dialog.getByRole("button", { name: "Cerrar" }).click();
  await expect(opener).toBeFocused();
});
