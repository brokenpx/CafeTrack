import Link from "next/link";
import { PanelPending } from "@/components/panel-pending";
import { ProductionNav } from "@/components/production-nav";
import { requireRole } from "@/lib/auth/session";

export const metadata = { title: "Administración | CaféTrack" };

export default async function AdminPanel() {
  const actor = await requireRole("admin");
  return (
    <PanelPending
      actor={actor}
      modules={
        <div className="flex flex-wrap gap-3">
          <Link
            href="/panel/admin/usuarios"
            className="inline-flex min-h-13 w-fit items-center rounded-full bg-pine px-6 font-semibold text-white transition-colors hover:bg-leaf"
          >
            Gestionar usuarios
          </Link>
          <ProductionNav />
        </div>
      }
      scope="Catálogo, pedidos, pagos, reportes y auditoría se habilitarán en fases posteriores del proyecto."
    />
  );
}
