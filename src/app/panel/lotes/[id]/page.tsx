import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LotTraceView } from "@/components/lot-trace";
import { Alert } from "@/components/ui/alert";
import { BackLink } from "@/components/ui/links";
import { requireRoles } from "@/lib/auth/session";
import { getLotTrace } from "@/lib/produccion/queries";
import { createClient } from "@/lib/supabase/server";
import { AssessmentForm } from "../lot-forms";

export const metadata: Metadata = { title: "Lote | CaféTrack" };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function LotPage({ params, searchParams }: Props) {
  await requireRoles("admin", "distributor");
  const { id } = await params;
  const query = await searchParams;
  const trace = await getLotTrace(await createClient(), id);

  if (!trace.ok) {
    return (
      <section className="grid gap-6">
        <BackLink href="/panel/lotes">Volver a lotes</BackLink>
        <Alert tone="error">No se pudo cargar la trazabilidad del lote. Inténtalo de nuevo.</Alert>
      </section>
    );
  }
  // Un lote ajeno es indistinguible de uno inexistente.
  if (!trace.data) notFound();

  return (
    <div className="grid gap-12">
      <div className="grid gap-5">
        <BackLink href="/panel/lotes">Volver a lotes</BackLink>
        {query.creado === "1" && (
          <Alert tone="success">Lote recibido. Su entrada inicial de inventario quedó registrada.</Alert>
        )}
      </div>
      <LotTraceView trace={trace.data} />
      <section aria-labelledby="evaluar-title" className="grid gap-5">
        <h2 id="evaluar-title" className="font-serif text-3xl font-semibold">Registrar evaluación de calidad</h2>
        <AssessmentForm lotId={trace.data.lot.id} initialKey={randomUUID()} />
      </section>
    </div>
  );
}
