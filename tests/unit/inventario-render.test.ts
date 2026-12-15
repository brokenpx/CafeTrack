import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AdjustmentForm, LossForm } from "@/app/panel/inventario/inventory-forms";
import { BalanceSummary } from "@/components/balance-summary";
import { MovementTable } from "@/components/movement-table";
import { ProductionNav } from "@/components/production-nav";
import type { Movement } from "@/lib/produccion/types";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(), createActionClient: vi.fn() }));

const KEY = "00000000-0000-4000-8000-0000000000a1";
const LOT = "00000000-0000-4000-8000-0000000000b2";
const D = "00000000-0000-4000-8000-0000000000c3";
const X = "00000000-0000-4000-8000-0000000000e5";

const render = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);
const names = (html: string) => [...html.matchAll(/<(?:input|select|textarea)[^>]*\sname="([^"]+)"/g)].map((match) => match[1]);

describe("formularios de inventario", () => {
  it("ajuste: clave y lote ocultos, sentido de lista cerrada, kg como texto y motivo obligatorio", () => {
    const html = render(createElement(AdjustmentForm, { lotId: LOT, initialKey: KEY }));
    expect(html).toContain(`name="clave" value="${KEY}"`);
    expect(html).toContain(`name="lote" value="${LOT}"`);
    expect(names(html)).toEqual(["clave", "lote", "sentido", "cantidad", "motivo"]);
    expect(html).toContain('<option value="entrada">');
    expect(html).toContain('<option value="salida">');
    expect(/<input[^>]*name="cantidad"[^>]*>/.exec(html)?.[0]).toContain('inputMode="decimal"');
    expect(/<input[^>]*name="cantidad"[^>]*>/.exec(html)?.[0]).toContain("required");
    expect(/<input[^>]*name="motivo"[^>]*>/.exec(html)?.[0]).toContain("required");
    expect(html).toMatch(/lo reservado en pedidos no se toca/);
    expect(html).not.toMatch(/name="(tipo|merma|responsable|saldo|precio|rol|pedido)"/);
  });

  it("merma: sin sentido (la base lo fija) y con la explicación de qué no puede consumir", () => {
    const html = render(createElement(LossForm, { lotId: LOT, initialKey: KEY }));
    expect(html).toContain(`name="clave" value="${KEY}"`);
    expect(names(html)).toEqual(["clave", "lote", "cantidad", "motivo"]);
    expect(html).toMatch(/No puede consumir kg reservados ni dejar saldo negativo/);
    expect(/<input[^>]*name="motivo"[^>]*>/.exec(html)?.[0]).toContain("required");
  });

  it("el motivo es de una línea y la cantidad admite hasta 13 caracteres (999999999.999)", () => {
    const html = render(createElement(AdjustmentForm, { lotId: LOT, initialKey: KEY }));
    expect(html).not.toContain("<textarea");
    expect(/<input[^>]*name="cantidad"[^>]*>/.exec(html)?.[0]).toContain('maxLength="13"');
    expect(/<input[^>]*name="motivo"[^>]*>/.exec(html)?.[0]).toContain('maxLength="500"');
  });
});

describe("BalanceSummary", () => {
  const figures = { physical: "90 kg", reserved: "70 kg", available: "20 kg", sold: "0 kg", loss: "10 kg" };

  it("presenta los cinco saldos con su etiqueta y la fórmula de disponible", () => {
    const html = render(createElement(BalanceSummary, { figures, label: "Saldos del lote X" }));
    expect(html).toContain('aria-label="Saldos del lote X"');
    expect(html).toMatch(/Físico[\s\S]*90 kg[\s\S]*Reservado[\s\S]*70 kg[\s\S]*Disponible[\s\S]*20 kg[\s\S]*Vendido[\s\S]*0 kg[\s\S]*Merma[\s\S]*10 kg/);
    expect(html).toContain("Físico menos reservado");
    expect(html).toContain("Pérdidas, ya descontadas del físico");
  });

  it("no calcula nada: muestra exactamente lo que recibe", () => {
    const html = render(createElement(BalanceSummary, { figures: { ...figures, available: "999 kg" }, label: "x" }));
    expect(html).toContain("999 kg");
    expect(html).not.toContain("20 kg");
  });
});

describe("MovementTable", () => {
  const entry: Movement = { id: X, type: "entry", quantityKg: 100, performedBy: D, createdAt: "2026-12-14T14:30:00+00:00", isLoss: false, reason: null };
  const loss: Movement = { id: LOT, type: "adjustment_out", quantityKg: 10, performedBy: D, createdAt: "2026-12-15T10:00:00+00:00", isLoss: true, reason: "Humedad ficticia" };

  it("vacío: lo declara", () => {
    expect(render(createElement(MovementTable, { movements: [], truncated: false, people: {} }))).toContain("Este lote no tiene movimientos registrados.");
  });

  it("muestra tipo, kg, motivo y responsable; «—» donde no hay motivo", () => {
    const html = render(createElement(MovementTable, { movements: [entry, loss], truncated: false, people: { [D]: "Administradora ficticia" } }));
    expect(html).toContain("Entrada inicial");
    expect(html).toContain(">Merma<");
    expect(html).toContain("Humedad ficticia");
    expect(html).toContain("Administradora ficticia");
    expect(html).toContain("<td class=\"py-3 pr-4\">—</td>");
  });

  it("nombra «Usuario autorizado» a quien no puede ver y escapa el motivo", () => {
    const html = render(createElement(MovementTable, {
      movements: [{ ...loss, reason: "<img src=x onerror=alert(1)>" }], truncated: false, people: {},
    }));
    expect(html).toContain("Usuario autorizado");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("avisa solo cuando la lectura llegó al límite", () => {
    expect(render(createElement(MovementTable, { movements: [entry], truncated: true, people: {} }))).toContain("primeros 200 movimientos");
    expect(render(createElement(MovementTable, { movements: [entry], truncated: false, people: {} }))).not.toContain("primeros 200");
  });
});

describe("navegación", () => {
  it("el acceso a Inventario está junto a productores y lotes", () => {
    const html = render(createElement(ProductionNav));
    expect(html).toContain('href="/panel/inventario"');
    expect(html).toMatch(/Productores[\s\S]*Lotes y calidad[\s\S]*Inventario/);
  });
});
