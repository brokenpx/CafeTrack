import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ArchiveForm } from "@/app/panel/productores/archive-form";
import { CreateProducerForm, EditProducerForm } from "@/app/panel/productores/producer-forms";
import { AssessmentForm, ReceiveLotForm } from "@/app/panel/lotes/lot-forms";
import type { Producer } from "@/lib/produccion/types";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(), createActionClient: vi.fn() }));

const KEY = "00000000-0000-4000-8000-0000000000a1";
const ID = "00000000-0000-4000-8000-0000000000b2";
const DIST = "00000000-0000-4000-8000-0000000000c3";

const producer: Producer = {
  id: ID, distributorId: DIST, name: "Productor ficticio", documentNumber: "20-123", phone: null, department: "Junín",
  province: "Chanchamayo", district: "Perené", locality: "Localidad ficticia", farmName: null, latitude: -12.5,
  longitude: -75.25, archivedAt: null, createdAt: "2026-12-01T10:00:00+00:00",
};

const render = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);
const names = (html: string) => [...html.matchAll(/<(?:input|select|textarea)[^>]*\sname="([^"]+)"/g)].map((match) => match[1]);

describe("formularios de la fase 3", () => {
  it("crear productor (distribuidor): clave de reintento y sin campo de responsable", () => {
    const html = render(createElement(CreateProducerForm, { initialKey: KEY, distributors: null }));
    expect(html).toContain(`name="clave" value="${KEY}"`);
    expect(names(html)).not.toContain("distribuidor");
    expect(names(html)).toEqual(expect.arrayContaining(["nombre", "departamento", "provincia", "distrito", "localidad", "latitud", "longitud"]));
  });

  it("crear productor (administración): elige entre distribuidores activos", () => {
    const html = render(createElement(CreateProducerForm, { initialKey: KEY, distributors: [{ id: DIST, name: "Luis" }] }));
    expect(names(html)).toContain("distribuidor");
    expect(html).toContain(`<option value="${DIST}">Luis</option>`);
    expect(html).toContain("Elige un distribuidor");
  });

  it("editar productor con lotes: nombre y procedencia de solo lectura, documento y teléfono editables", () => {
    const html = render(createElement(EditProducerForm, { producer, locked: true }));
    expect(html).toMatch(/ya tiene lotes/);
    const field = (name: string) => new RegExp(`<input[^>]*name="${name}"[^>]*>`).exec(html)?.[0] ?? "";
    for (const name of ["nombre", "departamento", "provincia", "distrito", "localidad", "finca", "latitud", "longitud"]) {
      expect(field(name), name).toContain("readOnly");
    }
    expect(field("documento")).not.toContain("readOnly");
    expect(field("telefono")).not.toContain("readOnly");
    expect(html).toContain(`name="id" value="${ID}"`);
  });

  it("editar productor sin lotes: todo editable y con el valor actual", () => {
    const html = render(createElement(EditProducerForm, { producer, locked: false }));
    expect(html).not.toContain("readOnly");
    expect(html).toContain('value="Productor ficticio"');
    expect(html).toContain('value="-12.5"');
  });

  it("archivar y restaurar usan el valor opuesto al estado actual", () => {
    expect(render(createElement(ArchiveForm, { id: ID, archived: false }))).toMatch(/name="archivar" value="true"[\s\S]*Archivar productor/);
    expect(render(createElement(ArchiveForm, { id: ID, archived: true }))).toMatch(/name="archivar" value="false"[\s\S]*Restaurar productor/);
  });

  it("recibir lote: clave, peso como texto, hora local y sin código, responsable ni precio", () => {
    const html = render(createElement(ReceiveLotForm, {
      initialKey: KEY, producers: [{ id: ID, label: "Productor ficticio — Localidad" }], selected: ID,
    }));
    expect(html).toContain(`name="clave" value="${KEY}"`);
    expect(names(html)).toEqual(["clave", "productor", "variedad", "proceso", "cosecha", "recibido", "peso", "notas"]);
    expect(/<input[^>]*name="peso"[^>]*>/.exec(html)?.[0]).toContain('inputMode="decimal"');
    expect(html).toContain("datetime-local");
    expect(html).toContain(`<option value="${ID}" selected`);
    expect(html).toContain("Lavado");
    expect(html).not.toMatch(/name="(codigo|precio|distribuidor|estado)"/);
  });

  it("evaluar lote: lote y clave ocultos, ningún dato obligatorio y aviso de que no certifica", () => {
    const html = render(createElement(AssessmentForm, { lotId: ID, initialKey: KEY }));
    expect(html).toContain(`name="clave" value="${KEY}"`);
    expect(html).toContain(`name="lote" value="${ID}"`);
    expect(names(html)).toEqual(["clave", "lote", "humedad", "defectos", "puntaje", "clasificacion", "observaciones"]);
    expect(html).not.toMatch(/required/);
    expect(html).toMatch(/No es una certificación/);
    expect(html).not.toMatch(/name="(evaluador|fecha|certificado)"/);
  });
});
