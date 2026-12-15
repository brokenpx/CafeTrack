// Saldos del inventario (solo presentación). Los textos ya vienen formateados: este componente no calcula nada.
// Fórmulas (docs/fase-4-diseno.md): disponible = físico − reservado; la merma ya está descontada del físico.
export type BalanceFigures = {
  physical: string;
  reserved: string;
  available: string;
  sold: string;
  loss: string;
};

const ITEMS: { key: keyof BalanceFigures; label: string; note: string }[] = [
  { key: "physical", label: "Físico", note: "Café que hay en bodega" },
  { key: "reserved", label: "Reservado", note: "Comprometido en pedidos confirmados" },
  { key: "available", label: "Disponible", note: "Físico menos reservado" },
  { key: "sold", label: "Vendido", note: "Despachado y entregado" },
  { key: "loss", label: "Merma", note: "Pérdidas, ya descontadas del físico" },
];

export function BalanceSummary({ figures, label }: { figures: BalanceFigures; label: string }) {
  return (
    <dl aria-label={label} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
      {ITEMS.map((item) => (
        <div key={item.key} className="grid gap-1 rounded-lg border border-pine/20 bg-white p-4">
          <dt className="text-sm font-semibold">{item.label}</dt>
          <dd className="font-serif text-2xl font-semibold text-pine">{figures[item.key]}</dd>
          <dd className="text-xs text-ink">{item.note}</dd>
        </div>
      ))}
    </dl>
  );
}
