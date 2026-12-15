import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LotInventoryPage from "@/app/panel/inventario/[id]/page";
import InventoryPage from "@/app/panel/inventario/page";
import { requireRoles } from "@/lib/auth/session";
import { listBalances } from "@/lib/inventario/queries";
import type { Balance } from "@/lib/inventario/types";
import { getLotTrace } from "@/lib/produccion/queries";
import type { LotTrace } from "@/lib/produccion/types";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})), createActionClient: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireRoles: vi.fn(), requireRole: vi.fn() }));
vi.mock("@/lib/inventario/queries", () => ({ listBalances: vi.fn() }));
vi.mock("@/lib/produccion/queries", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getLotTrace: vi.fn(),
}));

const LOT = "00000000-0000-4000-8000-0000000000b2";
const PEOPLE = { "00000000-0000-4000-8000-0000000000c3": "Responsable Ficticio" };

const actor = (role: "admin" | "distributor") =>
  ({ id: "00000000-0000-4000-8000-0000000000c3", email: "x@example.test", fullName: "Persona ficticia", phone: null, role });

function balance(over: Partial<Balance> = {}): Balance {
  return {
    lotId: LOT, code: "LOT-2026-0001", status: "activo",
    physicalKg: 90, reservedKg: 70, availableKg: 20, soldKg: 0, lossKg: 10, ...over,
  };
}

function trace(over: Partial<LotTrace> = {}): LotTrace {
  return {
    lot: {
      id: LOT, code: "LOT-2026-0001", producerId: "p1", distributorId: "d1", variety: "Caturra", harvestDate: null,
      receivedAt: "2026-12-01T15:00:00Z", processType: "washed", receivedWeightKg: 100, status: "activo", notes: null,
    },
    producer: null, distributorName: null, assessments: [], movementsTruncated: false, people: PEOPLE,
    balance: balance(),
    movements: [{
      id: "m1", type: "adjustment_out", quantityKg: 10, performedBy: "00000000-0000-4000-8000-0000000000c3",
      createdAt: "2026-12-02T15:00:00Z", isLoss: true, reason: "Humedad en bodega ficticia",
    }],
    ...over,
  };
}

const html = async (node: Promise<unknown>) => renderToStaticMarkup((await node) as never);
const detail = () => html(LotInventoryPage({ params: Promise.resolve({ id: LOT }) }));

beforeEach(() => {
  vi.mocked(requireRoles).mockReset();
  vi.mocked(listBalances).mockReset();
  vi.mocked(getLotTrace).mockReset();
});

describe("/panel/inventario/[id]", () => {
  it("la administración ve el saldo, el libro con la merma y los dos formularios", async () => {
    vi.mocked(requireRoles).mockResolvedValue(actor("admin"));
    vi.mocked(getLotTrace).mockResolvedValue({ ok: true, data: trace() });
    const page = await detail();
    expect(requireRoles).toHaveBeenCalledWith("admin", "distributor");
    expect(page).toContain("Inventario del lote LOT-2026-0001");
    expect(page).toMatch(/Físico[\s\S]*90 kg[\s\S]*Reservado[\s\S]*70 kg[\s\S]*Disponible[\s\S]*20 kg/);
    expect(page).toContain("Merma");
    expect(page).toContain("Humedad en bodega ficticia");
    expect(page).toContain("Registrar ajuste");
    expect(page).toContain("Registrar merma");
    expect(page).toContain('name="sentido"');
    expect(page.match(/name="clave" value="[0-9a-f-]{36}"/g)).toHaveLength(2);
    expect(page).not.toContain("Solo la administración puede registrar");
  });

  it("el distribuidor solo consulta: sin formularios ni claves de reintento", async () => {
    vi.mocked(requireRoles).mockResolvedValue(actor("distributor"));
    vi.mocked(getLotTrace).mockResolvedValue({ ok: true, data: trace() });
    const page = await detail();
    expect(page).toContain("Libro de movimientos");
    expect(page).toContain("Solo la administración puede registrar ajustes y mermas");
    expect(page).not.toContain("Registrar ajuste");
    expect(page).not.toContain("Registrar merma");
    expect(page).not.toContain("<form");
    expect(page).not.toContain('name="clave"');
    expect(page).not.toContain('name="cantidad"');
  });

  it("un lote ajeno o inexistente es 404 y no consulta nada más", async () => {
    vi.mocked(requireRoles).mockResolvedValue(actor("admin"));
    vi.mocked(getLotTrace).mockResolvedValue({ ok: true, data: null });
    await expect(detail()).rejects.toThrow("NOT_FOUND");
  });

  it("un error de lectura se muestra como error, no como lote vacío ni 404, y sin formularios", async () => {
    vi.mocked(requireRoles).mockResolvedValue(actor("admin"));
    vi.mocked(getLotTrace).mockResolvedValue({ ok: false });
    const page = await detail();
    expect(page).toContain("No se pudo cargar el inventario del lote");
    expect(page).not.toContain("<form");
  });

  it("sin saldo devuelto por la base lo dice, no inventa ceros, y el administrador conserva los formularios", async () => {
    vi.mocked(requireRoles).mockResolvedValue(actor("admin"));
    vi.mocked(getLotTrace).mockResolvedValue({ ok: true, data: trace({ balance: null }) });
    const page = await detail();
    expect(page).toContain("No hay saldo disponible para este lote");
    expect(page).not.toContain("<dl");
    expect(page).toContain("Registrar ajuste");
  });
});

describe("/panel/inventario", () => {
  const list = () => html(InventoryPage());

  it("suma los totales en milésimas sin errores de coma flotante y enlaza cada lote", async () => {
    vi.mocked(requireRoles).mockResolvedValue(actor("admin"));
    vi.mocked(listBalances).mockResolvedValue({
      ok: true,
      data: {
        truncated: false,
        rows: [
          balance({ physicalKg: 0.1, reservedKg: 0, availableKg: 0.1, soldKg: 0, lossKg: 0 }),
          balance({ lotId: "00000000-0000-4000-8000-0000000000d4", code: "LOT-2026-0002", physicalKg: 0.2, reservedKg: 0, availableKg: 0.2, soldKg: 0, lossKg: 0 }),
        ],
      },
    });
    const page = await list();
    expect(requireRoles).toHaveBeenCalledWith("admin", "distributor");
    expect(page).toContain("0.3 kg");
    expect(page).not.toContain("0.30000000000000004");
    expect(page).toContain(`href="/panel/inventario/${LOT}"`);
    expect(page).toContain('href="/panel/inventario/00000000-0000-4000-8000-0000000000d4"');
  });

  it("muestra la situación con texto y el estado archivado", async () => {
    vi.mocked(requireRoles).mockResolvedValue(actor("distributor"));
    vi.mocked(listBalances).mockResolvedValue({
      ok: true,
      data: {
        truncated: false,
        rows: [
          balance({ code: "LOT-A", physicalKg: 10, reservedKg: 10, availableKg: 0 }),
          balance({ lotId: "00000000-0000-4000-8000-0000000000d4", code: "LOT-B", physicalKg: 0, reservedKg: 0, availableKg: 0 }),
          balance({ lotId: "00000000-0000-4000-8000-0000000000e5", code: "LOT-C", status: "archivado" }),
        ],
      },
    });
    const page = await list();
    expect(page).toContain("Todo reservado");
    expect(page).toContain("Agotado");
    expect(page).toContain("Archivado");
  });

  it("un error de lectura no se confunde con una lista vacía", async () => {
    vi.mocked(requireRoles).mockResolvedValue(actor("admin"));
    vi.mocked(listBalances).mockResolvedValue({ ok: false });
    const page = await list();
    expect(page).toContain("No se pudo cargar el inventario");
    expect(page).not.toContain("Aún no hay lotes");
    expect(page).not.toContain("<table");
  });

  it("una lista vacía lo dice y una lista truncada avisa de que los totales son parciales", async () => {
    vi.mocked(requireRoles).mockResolvedValue(actor("admin"));
    vi.mocked(listBalances).mockResolvedValue({ ok: true, data: { rows: [], truncated: false } });
    const empty = await list();
    expect(empty).toContain("Aún no hay lotes con inventario");
    expect(empty).not.toContain("<table");

    vi.mocked(listBalances).mockResolvedValue({ ok: true, data: { rows: [balance()], truncated: true } });
    const truncated = await list();
    expect(truncated).toContain("Se muestran los primeros 200 lotes");
    expect(truncated).toContain("<table");
  });

  it("no muestra precio, catálogo ni pedidos", async () => {
    vi.mocked(requireRoles).mockResolvedValue(actor("admin"));
    vi.mocked(listBalances).mockResolvedValue({ ok: true, data: { rows: [balance()], truncated: false } });
    const page = await list();
    expect(page).not.toMatch(/precio|S\/\s?\d|catálogo|href="\/panel\/(pedidos|catalogo|pagos)/i);
  });
});
