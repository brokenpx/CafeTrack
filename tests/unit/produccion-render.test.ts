import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LotTraceView } from "@/components/lot-trace";
import type { LotTrace } from "@/lib/produccion/types";

const P = "00000000-0000-4000-8000-0000000000b2";
const D = "00000000-0000-4000-8000-0000000000c3";
const L = "00000000-0000-4000-8000-0000000000d4";
const X = "00000000-0000-4000-8000-0000000000e5";
const OUTSIDER = "00000000-0000-4000-8000-0000000000f6";

const trace: LotTrace = {
  lot: {
    id: L, code: "LT-20261214-ABC234", producerId: P, distributorId: D, variety: "Caturra", harvestDate: "2026-11-30",
    receivedAt: "2026-12-14T14:30:00+00:00", processType: "washed", receivedWeightKg: 125.5, status: "activo", notes: "Café ficticio",
  },
  producer: {
    id: P, distributorId: D, name: "Productor ficticio", documentNumber: null, phone: null, department: "Junín",
    province: "Chanchamayo", district: "Perené", locality: "Localidad ficticia", farmName: null, latitude: -12.5,
    longitude: -75.25, archivedAt: null, createdAt: "2026-12-01T10:00:00+00:00",
  },
  distributorName: "Distribuidor ficticio",
  assessments: [
    {
      id: X, lotId: L, assessedBy: OUTSIDER, assessedAt: "2026-12-14T16:00:00+00:00", moisturePercent: 0, defectPercent: null,
      cuppingScore: 84.25, classification: "Especial", observations: "Notas de taza ficticias",
    },
  ],
  movements: [
    { id: X, type: "entry", quantityKg: 125.5, performedBy: D, createdAt: "2026-12-14T14:30:00+00:00", isLoss: false, reason: null },
  ],
  movementsTruncated: false,
  balance: {
    lotId: L, code: "LT-20261214-ABC234", status: "activo", physicalKg: 125.5, reservedKg: 0, availableKg: 125.5, soldKg: 0, lossKg: 0,
  },
  people: { [D]: "Distribuidor ficticio" },
};

const html = (value: LotTrace) => renderToStaticMarkup(createElement(LotTraceView, { trace: value }));

describe("LotTraceView", () => {
  it("muestra origen, responsable, calidad y movimientos del lote", () => {
    const out = html(trace);
    expect(out).toContain("Lote LT-20261214-ABC234");
    expect(out).toContain("Productor ficticio");
    expect(out).toContain("Localidad ficticia, Perené, Chanchamayo, Junín");
    expect(out).toContain("Distribuidor ficticio");
    expect(out).toContain("125.5 kg");
    expect(out).toContain("14/12/2026 09:30");
    expect(out).toContain("Entrada inicial");
    expect(out).toContain("Especial");
    expect(out).toContain(`/panel/productores/${P}`);
  });

  it("distingue «no medido» (—) de cero y nombra a quien no puede ver", () => {
    const out = html(trace);
    expect(out).toContain("0 %");
    expect(out).toContain("84.25");
    expect(out).toContain("—");
    expect(out).toContain("Usuario autorizado");
  });

  it("aclara que las evaluaciones no son una certificación", () => {
    expect(html(trace)).toMatch(/no constituyen una certificación/);
  });

  it("estados vacíos: sin evaluaciones, sin movimientos y sin productor visible", () => {
    const out = html({ ...trace, assessments: [], movements: [], producer: null, distributorName: null });
    expect(out).toContain("Este lote aún no tiene evaluaciones.");
    expect(out).toContain("Este lote no tiene movimientos registrados.");
    expect(out).toContain("No se puede mostrar el productor de este lote.");
  });

  it("muestra el saldo calculado por la base y enlaza al inventario del lote", () => {
    const out = html({
      ...trace,
      balance: { ...trace.balance!, physicalKg: 90, reservedKg: 70, availableKg: 20, soldKg: 0, lossKg: 10 },
    });
    expect(out).toMatch(/Saldo de inventario/);
    expect(out).toMatch(/Físico[\s\S]*90 kg[\s\S]*Reservado[\s\S]*70 kg[\s\S]*Disponible[\s\S]*20 kg[\s\S]*Vendido[\s\S]*0 kg[\s\S]*Merma[\s\S]*10 kg/);
    expect(out).toContain(`/panel/inventario/${L}`);
  });

  it("sin saldo devuelto por la base lo declara, sin inventar ceros", () => {
    const out = html({ ...trace, balance: null });
    expect(out).toContain("No hay saldo disponible para este lote.");
    expect(out).not.toMatch(/Reservado/);
  });

  it("el libro distingue la merma y muestra el motivo de ajustes y mermas", () => {
    const out = html({
      ...trace,
      movements: [
        ...trace.movements,
        { id: L, type: "adjustment_out", quantityKg: 10, performedBy: D, createdAt: "2026-12-15T10:00:00+00:00", isLoss: true, reason: "Humedad en bodega ficticia" },
        { id: P, type: "adjustment_in", quantityKg: 2.5, performedBy: D, createdAt: "2026-12-15T11:00:00+00:00", isLoss: false, reason: "Conteo ficticio" },
      ],
    });
    expect(out).toContain(">Merma<");
    expect(out).toContain("Humedad en bodega ficticia");
    expect(out).toContain("Ajuste de entrada");
    expect(out).toContain("Conteo ficticio");
  });

  it("avisa cuando el libro llegó al límite de lectura", () => {
    expect(html({ ...trace, movementsTruncated: true })).toContain("Se muestran los primeros 200 movimientos del lote.");
    expect(html(trace)).not.toContain("Se muestran los primeros 200 movimientos");
  });

  it("los pedidos asociados quedan señalados como pendientes de la fase 5", () => {
    expect(html(trace)).toMatch(/Pedidos asociados[\s\S]*fase 5/);
  });

  it("no presenta precio ni publicación, que pertenecen a fases posteriores", () => {
    expect(html(trace)).not.toMatch(/precio|publicad|en venta|\bS\/ ?\d/i);
  });

  it("escapa texto con marcado enviado por una persona", () => {
    const out = html({ ...trace, lot: { ...trace.lot, notes: "<script>alert(1)</script>" } });
    expect(out).not.toContain("<script>");
    expect(out).toContain("&lt;script&gt;");
  });
});
