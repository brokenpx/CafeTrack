import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { BackLink, Badge, ButtonLink } from "@/components/ui/links";
import { homeFor } from "@/lib/auth/roles";
import { requireRoles } from "@/lib/auth/session";
import { formatKg, formatLimaDateTime } from "@/lib/produccion/format";
import { listLots, producerNames } from "@/lib/produccion/queries";
import { PROCESS_LABELS } from "@/lib/produccion/types";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Lotes | CaféTrack" };

export default async function LotsPage() {
  const actor = await requireRoles("admin", "distributor");
  const supabase = await createClient();
  const lots = await listLots(supabase);
  const producers = lots.ok ? await producerNames(supabase, lots.data.rows.map((row) => row.producerId)) : null;

  return (
    <section aria-labelledby="lotes-title" className="grid gap-6">
      <BackLink href={homeFor(actor.role)}>Volver al panel</BackLink>
      <h1 id="lotes-title" className="font-serif text-4xl font-semibold tracking-tight">Lotes y calidad</h1>
      <ButtonLink href="/panel/lotes/nuevo">Recibir lote</ButtonLink>

      {!lots.ok && <Alert tone="error">No se pudo cargar la lista de lotes. Inténtalo de nuevo.</Alert>}
      {lots.ok && lots.data.rows.length === 0 && (
        <Alert tone="info">Aún no hay lotes. Recibe el primero para iniciar su trazabilidad.</Alert>
      )}
      {lots.ok && lots.data.truncated && <Alert tone="info">Se muestran los 200 lotes más recientes.</Alert>}
      {lots.ok && lots.data.rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-176 text-left text-sm">
            <caption className="sr-only">Lotes recibidos, del más reciente al más antiguo</caption>
            <thead>
              <tr className="border-b border-pine/20">
                <th scope="col" className="py-2 pr-4">Código</th>
                <th scope="col" className="py-2 pr-4">Productor</th>
                <th scope="col" className="py-2 pr-4">Variedad</th>
                <th scope="col" className="py-2 pr-4">Proceso</th>
                <th scope="col" className="py-2 pr-4">Recepción</th>
                <th scope="col" className="py-2 pr-4">Peso recibido</th>
                <th scope="col" className="py-2">Estado</th>
              </tr>
            </thead>
            <tbody>
              {lots.data.rows.map((lot) => (
                <tr key={lot.id} className="border-b border-pine/10 align-top">
                  <td className="py-3 pr-4">
                    <Link href={`/panel/lotes/${lot.id}`} className="font-semibold underline underline-offset-4">{lot.code}</Link>
                  </td>
                  <td className="py-3 pr-4">{producers?.ok ? producers.data[lot.producerId] ?? "—" : "—"}</td>
                  <td className="py-3 pr-4">{lot.variety}</td>
                  <td className="py-3 pr-4">{PROCESS_LABELS[lot.processType]}</td>
                  <td className="py-3 pr-4">{formatLimaDateTime(lot.receivedAt)}</td>
                  <td className="py-3 pr-4">{formatKg(lot.receivedWeightKg)}</td>
                  <td className="py-3">{lot.status === "activo" ? <Badge>Activo</Badge> : <Badge tone="muted">Archivado</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
