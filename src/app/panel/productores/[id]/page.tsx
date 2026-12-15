import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { BackLink, Badge, ButtonLink } from "@/components/ui/links";
import { requireRoles } from "@/lib/auth/session";
import { formatDate, formatKg, formatLimaDateTime } from "@/lib/produccion/format";
import { getProducer, listLots, personNames } from "@/lib/produccion/queries";
import { PROCESS_LABELS } from "@/lib/produccion/types";
import { createClient } from "@/lib/supabase/server";
import { ArchiveForm } from "../archive-form";
import { EditProducerForm } from "../producer-forms";

export const metadata: Metadata = { title: "Productor | CaféTrack" };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ProducerPage({ params, searchParams }: Props) {
  await requireRoles("admin", "distributor");
  const { id } = await params;
  const query = await searchParams;
  const supabase = await createClient();

  const loaded = await getProducer(supabase, id);
  if (!loaded.ok) {
    return (
      <section className="grid gap-6">
        <BackLink href="/panel/productores">Volver a productores</BackLink>
        <Alert tone="error">No se pudo cargar el productor. Inténtalo de nuevo.</Alert>
      </section>
    );
  }
  // Un productor ajeno es indistinguible de uno inexistente.
  const producer = loaded.data;
  if (!producer) notFound();

  const [lots, owner] = await Promise.all([listLots(supabase, producer.id), personNames(supabase, [producer.distributorId])]);
  const archived = producer.archivedAt !== null;
  // Si no se pudieron leer los lotes, se asume que existen: es lo prudente y la base lo comprueba de todos modos.
  const hasLots = !lots.ok || lots.data.rows.length > 0;

  return (
    <div className="grid gap-12">
      <section aria-labelledby="productor-title" className="grid gap-5">
        <BackLink href="/panel/productores">Volver a productores</BackLink>
        {query.creado === "1" && <Alert tone="success">Productor registrado.</Alert>}
        <div className="flex flex-wrap items-center gap-3">
          <h1 id="productor-title" className="font-serif text-4xl font-semibold tracking-tight">{producer.name}</h1>
          {archived ? <Badge tone="muted">Archivado</Badge> : <Badge>Activo</Badge>}
        </div>
        <dl className="grid max-w-xl gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
          <dt className="font-semibold">Distribuidor responsable</dt>
          <dd>{owner.ok ? owner.data[producer.distributorId] ?? "—" : "—"}</dd>
          <dt className="font-semibold">Documento</dt>
          <dd>{producer.documentNumber ?? "—"}</dd>
          <dt className="font-semibold">Teléfono</dt>
          <dd>{producer.phone ?? "—"}</dd>
          <dt className="font-semibold">Procedencia</dt>
          <dd>{producer.locality}, {producer.district}, {producer.province}, {producer.department}</dd>
          <dt className="font-semibold">Finca</dt>
          <dd>{producer.farmName ?? "—"}</dd>
          <dt className="font-semibold">Coordenadas</dt>
          <dd>{producer.latitude !== null && producer.longitude !== null ? `${producer.latitude}, ${producer.longitude}` : "—"}</dd>
        </dl>
      </section>

      <section aria-labelledby="lotes-title" className="grid gap-5">
        <h2 id="lotes-title" className="font-serif text-3xl font-semibold">Lotes recibidos</h2>
        {archived
          ? <Alert tone="info">El productor está archivado: no se pueden recibir lotes nuevos hasta restaurarlo.</Alert>
          : <ButtonLink href={`/panel/lotes/nuevo?productor=${producer.id}`}>Recibir lote</ButtonLink>}
        {!lots.ok && <Alert tone="error">No se pudieron cargar los lotes de este productor.</Alert>}
        {lots.ok && lots.data.rows.length === 0 && <Alert tone="info">Este productor aún no tiene lotes.</Alert>}
        {lots.ok && lots.data.rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-176 text-left text-sm">
              <caption className="sr-only">Lotes recibidos de este productor</caption>
              <thead>
                <tr className="border-b border-pine/20">
                  <th scope="col" className="py-2 pr-4">Código</th>
                  <th scope="col" className="py-2 pr-4">Variedad</th>
                  <th scope="col" className="py-2 pr-4">Proceso</th>
                  <th scope="col" className="py-2 pr-4">Cosecha</th>
                  <th scope="col" className="py-2 pr-4">Recepción</th>
                  <th scope="col" className="py-2">Peso recibido</th>
                </tr>
              </thead>
              <tbody>
                {lots.data.rows.map((lot) => (
                  <tr key={lot.id} className="border-b border-pine/10">
                    <td className="py-3 pr-4">
                      <Link href={`/panel/lotes/${lot.id}`} className="font-semibold underline underline-offset-4">{lot.code}</Link>
                    </td>
                    <td className="py-3 pr-4">{lot.variety}</td>
                    <td className="py-3 pr-4">{PROCESS_LABELS[lot.processType]}</td>
                    <td className="py-3 pr-4">{formatDate(lot.harvestDate)}</td>
                    <td className="py-3 pr-4">{formatLimaDateTime(lot.receivedAt)}</td>
                    <td className="py-3">{formatKg(lot.receivedWeightKg)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="editar-title" className="grid gap-5">
        <h2 id="editar-title" className="font-serif text-3xl font-semibold">Editar datos</h2>
        <EditProducerForm producer={producer} locked={hasLots} />
      </section>

      <section aria-labelledby="archivar-title" className="grid gap-5">
        <h2 id="archivar-title" className="font-serif text-3xl font-semibold">Archivo</h2>
        <ArchiveForm id={producer.id} archived={archived} />
      </section>
    </div>
  );
}
