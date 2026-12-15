import { Alert } from "@/components/ui/alert";
import { formatKg, formatLimaDateTime, movementLabel } from "@/lib/produccion/format";
import type { Movement } from "@/lib/produccion/types";

const FALLBACK_PERSON = "Usuario autorizado";

// Libro de movimientos del lote (solo presentación), en orden cronológico. Los ajustes y las mermas muestran su
// motivo; el resto de los movimientos no lo tiene.
export function MovementTable({
  movements,
  truncated,
  people,
}: {
  movements: readonly Movement[];
  truncated: boolean;
  people: Record<string, string>;
}) {
  if (movements.length === 0) return <Alert tone="info">Este lote no tiene movimientos registrados.</Alert>;
  return (
    <div className="grid gap-3">
      {truncated && <Alert tone="info">Se muestran los primeros 200 movimientos del lote.</Alert>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-176 text-left text-sm">
          <caption className="sr-only">Movimientos de inventario del lote, en orden cronológico</caption>
          <thead>
            <tr className="border-b border-pine/20">
              <th scope="col" className="py-2 pr-4">Fecha</th>
              <th scope="col" className="py-2 pr-4">Movimiento</th>
              <th scope="col" className="py-2 pr-4">Cantidad</th>
              <th scope="col" className="py-2 pr-4">Motivo</th>
              <th scope="col" className="py-2">Registró</th>
            </tr>
          </thead>
          <tbody>
            {movements.map((item) => (
              <tr key={item.id} className="border-b border-pine/10 align-top">
                <td className="py-3 pr-4">{formatLimaDateTime(item.createdAt)}</td>
                <td className="py-3 pr-4">{movementLabel(item.type, item.isLoss)}</td>
                <td className="py-3 pr-4">{formatKg(item.quantityKg)}</td>
                <td className="py-3 pr-4">{item.reason ?? "—"}</td>
                <td className="py-3">{people[item.performedBy] ?? FALLBACK_PERSON}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
