# CaféTrack · Fase 4 · Inventario (diseño y contrato)

**Estado (14-dic-2026): implementada en local, NO aceptada.** S22 sigue bloqueada y el acceso protegido cerrado. Nada se ha ejecutado contra Supabase alojado ni visto con una sesión real. Este documento complementa a [fase-2-diseno.md](fase-2-diseno.md) (Revisión 6, que prevalece) y a [fase-3-diseno.md](fase-3-diseno.md). No modifica ninguna decisión aprobada de la fase 2.

## 1. Alcance

Entra en la fase 4: consultar físico, reservado, disponible, vendido y merma por lote; registrar **ajustes** y **mermas** justificados (solo administración); protegerlos con operaciones atómicas, idempotentes y seguras ante concurrencia; y defender la invariante `0 ≤ reservado ≤ físico ≤ 999 999 999.999`.

No entra: reservas, liberaciones y despachos (sus operaciones son de la fase 5; aquí solo se leen y se protege su invariante), `archivar_lote` y `actualizar_oferta` (fase 5: dependen de pedidos abiertos y catálogo), precio, catálogo, pedidos, pagos, paginación y dashboards.

La entrada inicial ya la crea `recibir_lote` (fase 3).

## 2. Fórmulas (fuente única: `private.saldos`)

| Saldo | Fórmula |
| --- | --- |
| Físico | entradas + ajustes de entrada − ajustes de salida − despachos |
| Reservado | reservas − liberaciones − despachos |
| Disponible | físico − reservado |
| Vendido | despachos |
| Merma | ajustes de salida con `is_loss = true` |

`private.saldos(p_lote uuid default null)` es `SECURITY INVOKER` y `STABLE`: corre con los permisos de quien llama, así que RLS limita las filas (un distribuidor solo ve sus lotes). La aplicación nunca recalcula saldos desde filas sueltas: los totales de la pantalla suman, en milésimas de kg con `BigInt`, los saldos que devuelve la base. Los ceros se escriben `0.000` para que la escala sea siempre 3.

## 3. Contrato de las operaciones

Todas llevan un `p_clave uuid` de reintento y se invocan con la sesión de la persona (`supabase.rpc`). Las funciones `public.*` son `SECURITY INVOKER` y solo delegan en `private.*` (`SECURITY DEFINER`, dueño `ct_ops`, `search_path` vacío), igual que en las fases 2 y 3.

| Función | Firma | Quién |
| --- | --- | --- |
| `ajustar_inventario` | `(p_clave uuid, p_lote uuid, p_sentido text, p_cantidad text, p_motivo text) → uuid` | Solo `admin` |
| `registrar_merma` | `(p_clave uuid, p_lote uuid, p_cantidad text, p_motivo text) → uuid` | Solo `admin` |
| `saldos_inventario` | `(p_lote uuid default null) → tabla` (`lote_id, codigo, estado, fisico, reservado, disponible, vendido, merma`) | Quien vea el lote bajo RLS |

Ambas escrituras llaman a un auxiliar común, `private.aplicar_ajuste`, **sin `EXECUTE` para nadie**. Pasos, en una sola transacción:

1. Exigir el rol `admin` (otro rol o sin sesión → `42501`).
2. Validar: `p_sentido` ∈ {`entrada`, `salida`}; cantidad con `parse_decimal(p, 9, 3, requerida)` y mayor que 0 (solo texto con punto; sin coma, notación científica ni redondeo); motivo obligatorio con `clean_text(…, 500, requerido)`.
3. `pg_advisory_xact_lock(183004, hash(actor:clave))` y releer por `(performed_by, idempotency_key)`. Reintento idéntico (lote, tipo, kg, `is_loss` y motivo) devuelve el mismo id sin escribir ni auditar. Otro contenido, o clave ya usada por una entrada, → `23505 IDEMPOTENCIA_CONFLICTO`.
4. `SELECT … FROM coffee_lots WHERE id = p_lote FOR UPDATE` (lote ajeno o inexistente → `42501`, indistinguibles). **Después**, en otra sentencia, leer `private.saldos` (si no, PostgreSQL podría leer la instantánea previa al bloqueo).
5. Una salida o merma con `kg > disponible` → `55000 STOCK_INSUFICIENTE` (nunca consume lo reservado). Una entrada que superaría 999 999 999.999 → `55000 STOCK_EXCEDIDO`.
6. Insertar **un** movimiento (`adjustment_in`, o `adjustment_out` con `is_loss = true` en la merma) y **una** fila de auditoría de lista cerrada (`lot_id`, `movement_type`, `is_loss`; sin kg ni motivo). Los rechazos y los reintentos no auditan.

Los mensajes internos de PostgreSQL nunca llegan al navegador: `src/lib/produccion/errors.ts` los traduce a una lista cerrada en español (se añadieron `STOCK_INSUFICIENTE`, `STOCK_EXCEDIDO` y `STOCK_INCOHERENTE`).

### Defensa en profundidad: `guard_stock`

Disparador `AFTER INSERT … FOR EACH ROW` en `inventory_movements`. Bloquea el lote (`FOR UPDATE`), relee `private.saldos` en una sentencia posterior y rechaza (`55000 STOCK_INCOHERENTE`) cualquier resultado con reservado < 0, reservado > físico o físico > 999 999 999.999. Falla cerrado si el lote no es visible. Cubre inserciones por cualquier otra vía, y fija el mismo protocolo de bloqueo que usará la fase 5 (pedido → lotes por UUID ascendente → nada más).

Consecuencia en las pruebas: una reserva exige tener físico detrás. El control positivo S10 de `integrity.sql` crea ahora la entrada del lote 24 antes de reservar; ningún caso se debilitó.

## 4. Privilegios nuevos (migración `20261214000700_fase4_inventario.sql`)

La migración no edita ninguna anterior. Concesiones a `ct_ops` (mínimas, por columna, sin `DELETE`):

- `inventory_movements`: `SELECT(is_loss, reason)` e `INSERT(is_loss, reason)`. Siguen sin `order_id` ni `reservation_id`, así que por los `CHECK` solo se pueden insertar `entry`, `adjustment_in` y `adjustment_out`: no hay vía a reservas, liberaciones ni despachos.
- `coffee_lots`: `UPDATE(updated_at)`. **Concesión fuera de la matriz 7.4 de la Revisión 6.** PostgreSQL exige algún privilegio `UPDATE` para ejecutar `SELECT … FOR UPDATE`. El disparador `touch` sobrescribe `updated_at`, de modo que no abre ninguna escritura de negocio. Alternativa descartada: bloqueo asesor, que obligaría a la fase 5 a apartarse del protocolo de bloqueo por fila de 5.1. Queda fijada en la lista blanca exacta de `tests/db/access.sql` (y una columna adicional se detecta: mutante M15).

`authenticated` no recibe privilegios nuevos (ya lee `inventory_movements` bajo RLS). `EXECUTE` se concede por firma a `authenticated` solo en `private.saldos`, `private.ajustar_inventario`, `private.registrar_merma` y las tres funciones públicas; `private.aplicar_ajuste` y `private.guard_stock` no tienen `EXECUTE` para ningún rol de la API. Lo demás (`public`, `anon`, `service_role`) queda revocado. `tests/db/access.sql` y `tests/db/surface.sql` fijan listas exactas (funciones: 9 → 12 públicas; 19 → 25 ejecutables por `authenticated`).

## 5. Aplicación (TypeScript)

- `src/lib/inventario/`: `types.ts`, `rows.ts` (`parseBalanceRow`; una fila mal formada se descarta), `balance.ts` (milésimas con `BigInt`, totales y situación: «Agotado», «Todo reservado», «Con disponible»), `queries.ts` (`listBalances`: error de lectura ≠ lista vacía, límite de 200 con aviso calculado sobre las filas recibidas), `validation.ts` (`parseAdjustment`, `parseLoss`: solo leen claves declaradas e ignoran `rol`, `precio`, `saldo`…; el kg es texto, nunca `Number`).
- `src/lib/produccion/`: el libro de movimientos suma `is_loss` y `reason`; `movementLabel` distingue «Merma»; `getLotTrace` incorpora el saldo y **falla completo** si falla cualquier lectura; el aviso de truncado indica que se muestran los primeros 200 movimientos.
- `src/app/panel/inventario/`: `actions.ts` (`ajustarInventario`, `registrarMerma`: `requireRole("admin")`, validar, `callRpc`, `revalidatePath` de `/panel/inventario`, `/panel/inventario/[id]` y `/panel/lotes/[id]`), `inventory-forms.tsx` (formularios con la clave de reintento que nace en el servidor, vía `useIdempotentAction`), `page.tsx` y `[id]/page.tsx`.
- Componentes: `balance-summary.tsx`, `movement-table.tsx`; `lot-trace.tsx` y `production-nav.tsx` actualizados; textos de alcance de `/panel/admin` y `/panel/distribuidor`.
- La compuerta sigue cerrada: las rutas son dinámicas y redirigen a `/acceso-cerrado`.

## 6. Pruebas

**PostgreSQL** (`node tests/db/run.mjs`, clúster desechable; resultado en RELEVO.md):

- `tests/db/inventario.sql` (nuevo, una transacción con `ROLLBACK`): caso **F4** exacto (100 kg físicos y 70 reservados: D1 no ajusta; A sin motivo falla; merma de 31 kg falla; merma autorizada de 10 kg deja 90 físicos, 70 reservados y 20 disponibles, con una anotación y una auditoría pese al reintento), fórmulas con un lote que tiene todos los tipos de movimiento, rechazo para D1/D2/comprador/anónimo, lista de cantidades inválidas (`0`, negativas, `1e2`, `NaN`, 4 decimales, vacías), límites y tope, aislamiento de `saldos_inventario`, escritura directa denegada, `ct_ops` sin identidad, equivalencia entre RPC pública y firma delegada, atomicidad (si la auditoría falla no queda movimiento), plan genérico y el disparador con inserciones directas.
- `access.sql`, `surface.sql` e `integrity.sql` actualizados como se explica arriba.
- `tests/db/concurrency.mjs` (dos sesiones sincronizadas por `pg_locks`): dos salidas de 60 kg sobre 100 disponibles con claves distintas (una prospera, la otra espera y falla con `STOCK_INSUFICIENTE`); mismo reintento simultáneo (un movimiento y una auditoría); merma de 31 kg contra una reserva en curso (espera al bloqueo del lote, relee y falla); dos inserciones directas de 60 kg que juntas dejarían saldo negativo (el disparador las serializa y la segunda falla con `STOCK_INCOHERENTE`).

**Contrapruebas por mutación sobre la migración** (en memoria, restaurando el archivo al terminar; script de trabajo fuera del repositorio). 19 mutaciones, **19 detectadas** (todas con código de salida 1 de `run.mjs`); 18 la detectó a la primera y una (M19) obligó a añadir un caso:

| Mutación | La detecta |
| --- | --- |
| M01 sin disparador `guard_stock` | `integrity.sql` e `inventario.sql` («Aceptado indebidamente») |
| M02 sin `FOR UPDATE` en la función de ajuste | `concurrency.mjs`: la segunda salida ya no falla con `STOCK_INSUFICIENTE` sino con `STOCK_INCOHERENTE`, que el disparador aún impone (el saldo sigue protegido; falla el mensaje y el contrato) |
| M03 sin `FOR UPDATE` en el disparador | `concurrency.mjs` (las dos inserciones directas ya no se serializan) |
| M04 sin bloqueo asesor del reintento | `concurrency.mjs` (el reintento simultáneo duplica) |
| M05 ajuste abierto a distribuidores | `inventario.sql` («el distribuidor dueño no ajusta») |
| M06 comparar contra físico y no contra disponible | `inventario.sql` (merma de 31 kg) |
| M07 merma sin `is_loss` | `inventario.sql` (caso F4: 90 / 70 / 20) |
| M08 entrada guardada como salida | `inventario.sql` |
| M09 reintento que ignora los kg | `inventario.sql` («clave con otros kg») |
| M10 / M11 auditoría omitida / duplicada | `inventario.sql` («una auditoría de lista cerrada») |
| M12 `saldos_inventario` como `DEFINER` | `surface.sql` («firmas») |
| M13 reservado sin restar despachos | `inventario.sql` (fórmulas) |
| M14 `EXECUTE` extra al auxiliar | `surface.sql` («firmas») |
| M15 columna `UPDATE` extra en `coffee_lots` | `access.sql` (lista blanca) |
| M16 / M17 disparador sin «reservado > físico» / sin tope | `integrity.sql` e `inventario.sql` |
| M18 función sin `STOCK_EXCEDIDO` | `inventario.sql` |
| M19 disparador sin «reservado negativo» | **Sobrevivió la primera vez.** Con el esquema íntegro es inalcanzable (la clave foránea de cierre y `one_closure` ya lo impiden), así que ningún caso lo ejercía. `inventario.sql` retira ahora esas dos capas dentro de la transacción de prueba (DDL transaccional, se revierte) y exige que el disparador rechace un segundo cierre; con eso se detecta |

La primera ejecución del ejecutor de mutaciones clasificaba mal los resultados (no leía el código de salida): se corrigió y se repitió completo antes de dar estas cifras.

**Vitest** (Supabase simulado): `inventario-lib` (filas, milésimas sin errores de coma flotante, totales, `listBalances`), `inventario-validation` (límites, decimales exactos, coma rechazada, campos inyectados), `inventario-actions` (compuerta cerrada, sin sesión, comprador, distribuidor, inactivo, argumentos exactos, revalidación, traducción de errores), `inventario-render` (clave oculta, formularios) e `inventario-pages` (las dos páginas: la administración ve los formularios y el distribuidor no, 404 de lote ajeno, error de lectura ≠ vacío, totales exactos, sin precio ni catálogo), más actualizaciones de `produccion-queries` y `produccion-render`. Total: 19 archivos, 427 pruebas.

**Contrapruebas por mutación sobre el código** (18, aplicadas una a una sobre los fuentes y restauradas; hashes verificados): acciones de ajuste y de merma sin exigir administrador, sentido invertido, kg convertidos con `Number`, motivo opcional, formularios visibles al distribuidor, error de lectura mostrado como lista vacía, redondeo por truncado, mensaje interno expuesto, sin revalidar la trazabilidad, lote ajeno sin 404, «truncado» sobre filas filtradas, lista abierta al comprador, cantidad cero aceptada, merma sin etiqueta propia, sin clave de reintento, sentido sin validar y totales con coma flotante. **16 se detectaron a la primera y 2 sobrevivieron:**

- **T05 motivo opcional** (`required: false` en la lectura): **equivalente**, porque `readCommon` repite la comprobación con «Escribe el motivo.». Combinando las dos capas (opcional y sin la segunda comprobación) se detecta en tres pruebas de `inventario-actions`.
- **T08 truncar en vez de redondear** en `toMilli`: **hueco real**; los valores de prueba eran exactos en coma flotante. Se añadió el caso `1.005` (`1.005 * 1000 = 1004.9999999999999`) y ahora se detecta.

Además, al escribir estas mutaciones se vio que **las dos páginas no tenían ninguna prueba**: de ahí `inventario-pages`.

**E2E** (`tests/e2e/acceso-cerrado.spec.ts`): `/panel/inventario`, `/panel/inventario/<uuid>` y `/panel/inventario/no-es-un-uuid` redirigen a `/acceso-cerrado`.

## 7. Limitaciones reales

1. Nada se ejecutó contra Supabase alojado. PostgREST (`/rpc/saldos_inventario`, la forma del `numeric` en JSON), el JWT real y `private.session_actor_id()` dependen de S22. **La fase 4 no puede aceptarse.**
2. Ninguna pantalla se ha visto con una sesión real; no hay prueba de navegador de `useIdempotentAction` (Vitest corre en Node sin DOM).
3. Listas limitadas a 200 filas (saldos y movimientos), sin paginación ni búsqueda (fase 7).
4. Reservas, liberaciones y despachos solo se prueban con inserciones directas del propietario del clúster; sus operaciones y la disponibilidad agregada para el catálogo llegan en la fase 5.
5. `UPDATE(updated_at)` en `coffee_lots` es una concesión nueva, mínima y documentada, fuera de la matriz 7.4.
6. Un ajuste de salida nunca consume lo reservado: para retirar kg reservados hay que liberar la reserva primero (fase 5).
