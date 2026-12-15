import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { BackLink } from "@/components/ui/links";
import { requireRoles } from "@/lib/auth/session";
import { listDistributors } from "@/lib/produccion/queries";
import { createClient } from "@/lib/supabase/server";
import { CreateProducerForm } from "../producer-forms";

export const metadata: Metadata = { title: "Registrar productor | CaféTrack" };

export default async function NewProducerPage() {
  const actor = await requireRoles("admin", "distributor");
  // La administración elige el distribuidor responsable entre los activos. Un distribuidor no elige: lo es él.
  const distributors = actor.role === "admin" ? await listDistributors(await createClient()) : null;

  return (
    <section aria-labelledby="nuevo-productor-title" className="grid gap-6">
      <BackLink href="/panel/productores">Volver a productores</BackLink>
      <h1 id="nuevo-productor-title" className="font-serif text-4xl font-semibold tracking-tight">
        Registrar productor
      </h1>
      {distributors && !distributors.ok && (
        <Alert tone="error">No se pudo cargar la lista de distribuidores. Inténtalo de nuevo.</Alert>
      )}
      {distributors?.ok && distributors.data.length === 0 && (
        <Alert tone="info">No hay distribuidores activos. Habilita uno en «Usuarios» antes de registrar productores.</Alert>
      )}
      {(distributors === null || (distributors.ok && distributors.data.length > 0)) && (
        <CreateProducerForm initialKey={randomUUID()} distributors={distributors?.ok ? distributors.data : null} />
      )}
    </section>
  );
}
