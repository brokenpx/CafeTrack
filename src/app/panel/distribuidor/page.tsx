import { PanelPending } from "@/components/panel-pending";
import { ProductionNav } from "@/components/production-nav";
import { requireRole } from "@/lib/auth/session";

export const metadata = { title: "Distribuidor | CaféTrack" };

export default async function DistributorPanel() {
  const actor = await requireRole("distributor");
  return (
    <PanelPending
      actor={actor}
      modules={<ProductionNav />}
      scope="Catálogo, pedidos y pagos se habilitarán en fases posteriores del proyecto."
    />
  );
}
