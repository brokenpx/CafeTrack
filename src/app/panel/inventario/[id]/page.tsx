import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BalanceSummary } from "@/components/balance-summary";
import { MovementTable } from "@/components/movement-table";
import { Alert } from "@/components/ui/alert";
import { BackLink } from "@/components/ui/links";
import { requireRoles } from "@/lib/auth/session";
import { formatKg } from "@/lib/produccion/format";
import { getLotTrace } from "@/lib/produccion/queries";
import { createClient } from "@/lib/supabase/server";
import { AdjustmentForm, LossForm } from "../inventory-forms";

export const metadata: Metadata = { title: "Inventario del lote | CaféTrack" };

type Props = { params: Promise<{ id: string }> };

export default async function LotInventoryPage({ params }: Props) {
  const actor = await requireRoles("admin", "distributor");
  const { id } = await params;
  const trace = await getLotTrace(await createClient(), id);

  if (!trace.ok) {
    return (
      <section className="grid gap-6">
        <BackLink href="/panel/inventario">Volver al inventario</BackLink>
        <Alert tone="error">No se pudo cargar el inventario del lote. Inténtalo de nuevo.</Alert>
      </section>
    );
  }
  // Un lote ajeno es indistinguible de uno inexistente.
  if (!trace.data) notFound();
  const { lot, balance, movements, movementsTruncated, people } = trace.data;

  return (
    <div className="grid gap-12">
      <section aria-labelledby="inv-lote-title" className="grid gap-5">
        <BackLink href="/panel/inventario">Volver al inventario</BackLink>
        <h1 id="inv-lote-title" className="font-serif text-4xl font-semibold tracking-tight">Inventario del lote {lot.code}</h1>
        <Link href={`/panel/lotes/${lot.id}`} className="w-fit text-sm font-semibold underline underline-offset-4">
          Ver trazabilidad completa
        </Link>
        {balance === null ? (
          <Alert tone="info">No hay saldo disponible para este lote.</Alert>
        ) : (
          <BalanceSummary
            label={`Saldos del lote ${lot.code}`}
            figures={{
              physical: formatKg(balance.physicalKg),
              reserved: formatKg(balance.reservedKg),
              available: formatKg(balance.availableKg),
              sold: formatKg(balance.soldKg),
              loss: formatKg(balance.lossKg),
            }}
          />
        )}
      </section>

      <section aria-labelledby="libro-title" className="grid gap-5">
        <h2 id="libro-title" className="font-serif text-3xl font-semibold">Libro de movimientos</h2>
        <MovementTable movements={movements} truncated={movementsTruncated} people={people} />
      </section>

      {actor.role === "admin" ? (
        <>
          <section aria-labelledby="ajuste-title" className="grid gap-5">
            <h2 id="ajuste-title" className="font-serif text-3xl font-semibold">Registrar ajuste</h2>
            <AdjustmentForm lotId={lot.id} initialKey={randomUUID()} />
          </section>
          <section aria-labelledby="merma-title" className="grid gap-5">
            <h2 id="merma-title" className="font-serif text-3xl font-semibold">Registrar merma</h2>
            <LossForm lotId={lot.id} initialKey={randomUUID()} />
          </section>
        </>
      ) : (
        <section aria-labelledby="ajustes-title" className="grid gap-3">
          <h2 id="ajustes-title" className="font-serif text-3xl font-semibold">Ajustes y mermas</h2>
          <Alert tone="info">
            Solo la administración puede registrar ajustes y mermas. Si el saldo de este lote no coincide con lo que
            hay en bodega, avisa a la administración con el motivo.
          </Alert>
        </section>
      )}
    </div>
  );
}
