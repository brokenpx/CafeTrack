import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { BackLink, ButtonLink } from "@/components/ui/links";
import { isUuid } from "@/lib/auth/profile";
import { requireRoles } from "@/lib/auth/session";
import { listProducers } from "@/lib/produccion/queries";
import { createClient } from "@/lib/supabase/server";
import { ReceiveLotForm } from "../lot-forms";

export const metadata: Metadata = { title: "Recibir lote | CaféTrack" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ReceiveLotPage({ searchParams }: Props) {
  await requireRoles("admin", "distributor");
  const query = await searchParams;
  const producers = await listProducers(await createClient());
  // Un productor archivado no admite lotes nuevos: no se ofrece (la base también lo rechaza).
  const options = producers.ok
    ? producers.data.rows.filter((row) => row.archivedAt === null).map((row) => ({ id: row.id, label: `${row.name} — ${row.locality}` }))
    : [];
  const preselected = typeof query.productor === "string" && isUuid(query.productor) && options.some((item) => item.id === query.productor)
    ? query.productor
    : undefined;

  return (
    <section aria-labelledby="recibir-title" className="grid gap-6">
      <BackLink href="/panel/lotes">Volver a lotes</BackLink>
      <h1 id="recibir-title" className="font-serif text-4xl font-semibold tracking-tight">Recibir lote</h1>
      {!producers.ok && <Alert tone="error">No se pudo cargar la lista de productores. Inténtalo de nuevo.</Alert>}
      {producers.ok && options.length === 0 && (
        <>
          <Alert tone="info">No hay productores activos. Registra uno antes de recibir un lote.</Alert>
          <ButtonLink href="/panel/productores/nuevo">Registrar productor</ButtonLink>
        </>
      )}
      {options.length > 0 && <ReceiveLotForm initialKey={randomUUID()} producers={options} selected={preselected} />}
    </section>
  );
}
