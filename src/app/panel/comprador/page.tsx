import { PanelPending } from "@/components/panel-pending";
import { requireRole } from "@/lib/auth/session";

export const metadata = { title: "Comprador | CaféTrack" };

export default async function BuyerPanel() {
  const actor = await requireRole("buyer");
  return <PanelPending actor={actor} scope="Aquí se consultará el catálogo y se seguirán tus pedidos." />;
}
