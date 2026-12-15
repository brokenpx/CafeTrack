import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3210";

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: true,
  workers: 1,
  reporter: "list",
  use: {
    baseURL,
    locale: "es-PE",
    browserName: "chromium",
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "pnpm exec next dev --hostname 127.0.0.1 --port 3210",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    // La compuerta del acceso protegido se fija cerrada: ninguna prueba depende del .env.local del equipo.
    env: { NEXT_TELEMETRY_DISABLED: "1", CAFETRACK_PROTECTED_ACCESS: "closed" },
  },
  projects: [
    { name: "móvil", use: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 }, hasTouch: true } },
    { name: "escritorio", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
