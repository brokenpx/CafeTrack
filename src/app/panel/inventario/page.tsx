import type { Metadata } from "next";
import Link from "next/link";
import { BalanceSummary } from "@/components/balance-summary";
import { Alert } from "@/components/ui/alert";
import { BackLink, Badge } from "@/components/ui/links";
import { homeFor } from "@/lib/auth/roles";
import { requireRoles } from "@/lib/auth/session";
import { formatMilliKg, SITUATION_LABELS, situationOf, totalsOf } from "@/lib/inventario/balance";
import { listBalances } from "@/lib/inventario/queries";
import { formatKg } from "@/lib/produccion/format";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Inventario | CaféTrack" };

export default async function InventoryPage() {
  const actor = await requireRoles("admin", "distributor");
  const balances = await listBalances(await createClient());
  const totals = balances.ok ? totalsOf(balances.data.rows) : null;

  return (
    <section aria-labelledby="inventario-title" className="grid gap-6">
      <BackLink href={homeFor(actor.role)}>Volver al panel</BackLink>
      <h1 id="inventario-title" className="font-serif text-4xl font-semibold tracking-tight">Inventario</h1>
      <p className="max-w-2xl text-sm text-ink">
        Los saldos los calcula la base de datos a partir del libro de movimientos de cada lote. Disponible es el
        físico menos lo reservado en pedidos. Los kg que se ajustan o se pierden salen solo de lo disponible.
      </p>

      {!balances.ok && <Alert tone="error">No se pudo cargar el inventario. Inténtalo de nuevo.</Alert>}
      {balances.ok && balances.data.rows.length === 0 && (
        <Alert tone="info">Aún no hay lotes con inventario. Recibe un lote para registrar su entrada inicial.</Alert>
      )}
      {balances.ok && balances.data.truncated && (
        <Alert tone="info">Se muestran los primeros 200 lotes: los totales solo cuentan los lotes mostrados.</Alert>
      )}
      {totals && balances.ok && balances.data.rows.length > 0 && (
        <>
          <BalanceSummary
            label="Totales de los lotes mostrados"
            figures={{
              physical: formatMilliKg(totals.physical),
              reserved: formatMilliKg(totals.reserved),
              available: formatMilliKg(totals.available),
              sold: formatMilliKg(totals.sold),
              loss: formatMilliKg(totals.loss),
            }}
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-176 text-left text-sm">
              <caption className="sr-only">Saldos de inventario por lote, en kg</caption>
              <thead>
                <tr className="border-b border-pine/20">
                  <th scope="col" className="py-2 pr-4">Lote</th>
                  <th scope="col" className="py-2 pr-4">Situación</th>
                  <th scope="col" className="py-2 pr-4">Físico</th>
                  <th scope="col" className="py-2 pr-4">Reservado</th>
                  <th scope="col" className="py-2 pr-4">Disponible</th>
                  <th scope="col" className="py-2 pr-4">Vendido</th>
                  <th scope="col" className="py-2">Merma</th>
                </tr>
              </thead>
              <tbody>
                {balances.data.rows.map((item) => (
                  <tr key={item.lotId} className="border-b border-pine/10 align-top">
                    <td className="py-3 pr-4">
                      <Link href={`/panel/inventario/${item.lotId}`} className="font-semibold underline underline-offset-4">
                        {item.code}
                      </Link>
                    </td>
                    <td className="py-3 pr-4">
                      {item.status === "archivado" ? (
                        <Badge tone="muted">Archivado</Badge>
                      ) : (
                        <Badge tone={situationOf(item) === "disponible" ? "neutral" : "muted"}>
                          {SITUATION_LABELS[situationOf(item)]}
                        </Badge>
                      )}
                    </td>
                    <td className="py-3 pr-4">{formatKg(item.physicalKg)}</td>
                    <td className="py-3 pr-4">{formatKg(item.reservedKg)}</td>
                    <td className="py-3 pr-4">{formatKg(item.availableKg)}</td>
                    <td className="py-3 pr-4">{formatKg(item.soldKg)}</td>
                    <td className="py-3">{formatKg(item.lossKg)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
