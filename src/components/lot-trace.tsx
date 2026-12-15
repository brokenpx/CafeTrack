import Link from "next/link";
import { BalanceSummary } from "@/components/balance-summary";
import { MovementTable } from "@/components/movement-table";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/links";
import {
  formatDate,
  formatKg,
  formatLimaDateTime,
  formatPercent,
  formatScore,
} from "@/lib/produccion/format";
import { PROCESS_LABELS, type LotTrace } from "@/lib/produccion/types";

const FALLBACK_PERSON = "Usuario autorizado";

// Vista de trazabilidad (solo presentación): origen, responsable, evaluaciones y movimientos del lote.
// Las evaluaciones son registros internos del distribuidor: no constituyen una certificación.
export function LotTraceView({ trace }: { trace: LotTrace }) {
  const { lot, producer, assessments, movements, people, balance } = trace;
  const person = (id: string) => people[id] ?? FALLBACK_PERSON;
  const latest = assessments[0] ?? null;

  return (
    <div className="grid gap-12">
      <section aria-labelledby="lote-title" className="grid gap-5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 id="lote-title" className="font-serif text-4xl font-semibold tracking-tight">Lote {lot.code}</h1>
          {lot.status === "activo" ? <Badge>Activo</Badge> : <Badge tone="muted">Archivado</Badge>}
        </div>
        <dl className="grid max-w-xl gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
          <dt className="font-semibold">Variedad</dt>
          <dd>{lot.variety}</dd>
          <dt className="font-semibold">Proceso</dt>
          <dd>{PROCESS_LABELS[lot.processType]}</dd>
          <dt className="font-semibold">Cosecha</dt>
          <dd>{formatDate(lot.harvestDate)}</dd>
          <dt className="font-semibold">Recepción</dt>
          <dd>{formatLimaDateTime(lot.receivedAt)} (hora de Lima)</dd>
          <dt className="font-semibold">Peso recibido</dt>
          <dd>{formatKg(lot.receivedWeightKg)}</dd>
          <dt className="font-semibold">Notas</dt>
          <dd className="whitespace-pre-line">{lot.notes ?? "—"}</dd>
        </dl>
      </section>

      <section aria-labelledby="origen-title" className="grid gap-5">
        <h2 id="origen-title" className="font-serif text-3xl font-semibold">Origen y responsable</h2>
        {producer ? (
          <dl className="grid max-w-xl gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
            <dt className="font-semibold">Productor</dt>
            <dd>
              <Link href={`/panel/productores/${producer.id}`} className="font-semibold underline underline-offset-4">
                {producer.name}
              </Link>
            </dd>
            <dt className="font-semibold">Procedencia</dt>
            <dd>{producer.locality}, {producer.district}, {producer.province}, {producer.department}</dd>
            <dt className="font-semibold">Finca</dt>
            <dd>{producer.farmName ?? "—"}</dd>
            <dt className="font-semibold">Coordenadas</dt>
            <dd>{producer.latitude !== null && producer.longitude !== null ? `${producer.latitude}, ${producer.longitude}` : "—"}</dd>
            <dt className="font-semibold">Distribuidor responsable</dt>
            <dd>{trace.distributorName ?? "—"}</dd>
          </dl>
        ) : (
          <Alert tone="info">No se puede mostrar el productor de este lote.</Alert>
        )}
      </section>

      <section aria-labelledby="calidad-title" className="grid gap-5">
        <h2 id="calidad-title" className="font-serif text-3xl font-semibold">Calidad</h2>
        {latest === null ? (
          <Alert tone="info">Este lote aún no tiene evaluaciones.</Alert>
        ) : (
          <>
            <p className="text-sm text-ink">
              Última evaluación: {formatLimaDateTime(latest.assessedAt)} por {person(latest.assessedBy)}. Las
              evaluaciones son registros internos y no constituyen una certificación.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-176 text-left text-sm">
                <caption className="sr-only">Historial de evaluaciones de calidad, de la más reciente a la más antigua</caption>
                <thead>
                  <tr className="border-b border-pine/20">
                    <th scope="col" className="py-2 pr-4">Fecha</th>
                    <th scope="col" className="py-2 pr-4">Evaluó</th>
                    <th scope="col" className="py-2 pr-4">Humedad</th>
                    <th scope="col" className="py-2 pr-4">Defectos</th>
                    <th scope="col" className="py-2 pr-4">Puntaje</th>
                    <th scope="col" className="py-2 pr-4">Clasificación</th>
                    <th scope="col" className="py-2">Observaciones</th>
                  </tr>
                </thead>
                <tbody>
                  {assessments.map((item) => (
                    <tr key={item.id} className="border-b border-pine/10 align-top">
                      <td className="py-3 pr-4">{formatLimaDateTime(item.assessedAt)}</td>
                      <td className="py-3 pr-4">{person(item.assessedBy)}</td>
                      <td className="py-3 pr-4">{formatPercent(item.moisturePercent)}</td>
                      <td className="py-3 pr-4">{formatPercent(item.defectPercent)}</td>
                      <td className="py-3 pr-4">{formatScore(item.cuppingScore)}</td>
                      <td className="py-3 pr-4">{item.classification ?? "—"}</td>
                      <td className="whitespace-pre-line py-3">{item.observations ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="saldo-title" className="grid gap-5">
        <h2 id="saldo-title" className="font-serif text-3xl font-semibold">Saldo de inventario</h2>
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
        <Link href={`/panel/inventario/${lot.id}`} className="w-fit text-sm font-semibold underline underline-offset-4">
          Ver inventario del lote
        </Link>
      </section>

      <section aria-labelledby="movimientos-title" className="grid gap-5">
        <h2 id="movimientos-title" className="font-serif text-3xl font-semibold">Movimientos de inventario</h2>
        <MovementTable movements={movements} truncated={trace.movementsTruncated} people={people} />
      </section>

      <section aria-labelledby="pedidos-title" className="grid gap-3">
        <h2 id="pedidos-title" className="font-serif text-3xl font-semibold">Pedidos asociados</h2>
        <Alert tone="info">
          Los pedidos que incluyan este lote se mostrarán aquí cuando el módulo de pedidos esté disponible (fase 5).
        </Alert>
      </section>
    </div>
  );
}
