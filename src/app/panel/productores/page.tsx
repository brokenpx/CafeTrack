import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { BackLink, Badge, ButtonLink } from "@/components/ui/links";
import { homeFor } from "@/lib/auth/roles";
import { requireRoles } from "@/lib/auth/session";
import { listProducers, personNames } from "@/lib/produccion/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Productores | CaféTrack" };

export default async function ProducersPage() {
  const actor = await requireRoles("admin", "distributor");
  const supabase = await createClient();
  const producers = await listProducers(supabase);
  // Solo la administración ve productores de varios distribuidores, así que solo ella necesita el responsable.
  const owners = actor.role === "admin" && producers.ok
    ? await personNames(supabase, producers.data.rows.map((row) => row.distributorId))
    : null;

  return (
    <section aria-labelledby="productores-title" className="grid gap-6">
      <BackLink href={homeFor(actor.role)}>Volver al panel</BackLink>
      <h1 id="productores-title" className="font-serif text-4xl font-semibold tracking-tight">Productores</h1>
      <ButtonLink href="/panel/productores/nuevo">Registrar productor</ButtonLink>

      {!producers.ok && <Alert tone="error">No se pudo cargar la lista de productores. Inténtalo de nuevo.</Alert>}
      {producers.ok && producers.data.rows.length === 0 && (
        <Alert tone="info">Aún no hay productores registrados. Registra el primero para poder recibir lotes.</Alert>
      )}
      {producers.ok && producers.data.truncated && (
        <Alert tone="info">Se muestran los primeros 200 productores.</Alert>
      )}
      {producers.ok && producers.data.rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-176 text-left text-sm">
            <caption className="sr-only">Productores registrados y su procedencia</caption>
            <thead>
              <tr className="border-b border-pine/20">
                <th scope="col" className="py-2 pr-4">Productor</th>
                <th scope="col" className="py-2 pr-4">Procedencia</th>
                {owners && <th scope="col" className="py-2 pr-4">Distribuidor</th>}
                <th scope="col" className="py-2 pr-4">Estado</th>
                <th scope="col" className="py-2"><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {producers.data.rows.map((row) => (
                <tr key={row.id} className="border-b border-pine/10 align-top">
                  <td className="py-3 pr-4 font-semibold">{row.name}</td>
                  <td className="py-3 pr-4">{row.locality}, {row.district}, {row.province}, {row.department}</td>
                  {owners && <td className="py-3 pr-4">{owners.ok ? owners.data[row.distributorId] ?? "—" : "—"}</td>}
                  <td className="py-3 pr-4">
                    {row.archivedAt ? <Badge tone="muted">Archivado</Badge> : <Badge>Activo</Badge>}
                  </td>
                  <td className="py-3">
                    <Link href={`/panel/productores/${row.id}`} className="font-semibold underline underline-offset-4">
                      Ver <span className="sr-only">{row.name}</span>
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
