# CaféTrack · Fase 2 · Diseño de datos y seguridad

**Revisión 6 · 14 de diciembre de 2026 · Diez tablas aprobadas · Diseño pendiente de aprobación final · Sin implementar**

Este documento desarrolla [DATABASE.md](../DATABASE.md) y [REQUISITOS.md](../REQUISITOS.md). Define diez tablas propias en PostgreSQL, las reglas de acceso y las pruebas previstas. Supabase seguirá administrando Auth. Sus tablas internas quedan fuera de las diez. Los predicados de este documento expresan el diseño y no constituyen una migración.

### Guía de esta revisión

| Punto revisado | Decisión | Secciones |
|---|---|---|
| Escrituras | Las identidades del cliente solo leen los datos permitidos y llaman a operaciones específicas. Las políticas internas de escritura pertenecen exclusivamente a `ct_ops`. | 7.1, 7.3 y 7.4 |
| Recepción | `recibir_lote` crea el lote y su única entrada en una transacción. El peso de la entrada debe coincidir exactamente con el recibido. | 3.3, 3.7, 4, 5.1, 7.4 y F3 |
| Reservas | Clave generada de reserva, FK compuesta por identidad, pedido, lote y kg, y cierre único compartido. | 3.7, 4 y 5.1 |
| Pagos | Solo se anula un pendiente. Confirmar y anular son decisiones excluyentes. Únicamente una devolución efectiva reduce un cobro confirmado. | 3.8, 4 y 5.2 |
| Roles técnicos | Prueba obligatoria de `private.session_actor_id()` en un proyecto Supabase alojado de pruebas. Si falla, se bloquea la aceptación sin ampliar permisos. | 6.1, 7.1 y S22 |
| Seguridad | Verificación prevista de esquemas publicados, privilegios SQL y equivalencia entre RPC y función delegada. | 7.5 y 8.1 a 8.3 |
| Evidencia | Se distinguen las comprobaciones del documento de las restricciones y pruebas aún pendientes en PostgreSQL y Supabase. | 8.4 |

## 1. Decisiones para revisar

- Cada perfil tiene un solo rol. Un distribuidor es una persona con perfil `distributor`. Los productores no necesitan cuenta. Cada registro de productor tiene un único distribuidor responsable, aunque lo haya creado un administrador.
- El comprador autenticado puede consultar una selección de datos comerciales de distintos vendedores. Cada pedido pertenece a un vendedor y admite varios lotes de ese vendedor. No habrá permisos cruzados entre distribuidores en este MVP.
- El precio queda fijado al crear el pedido. Se propone exigir un precio positivo para publicar y vender. Se admiten lotes sin precio mientras estén fuera del catálogo.
- La existencia se reconstruye desde movimientos. Los ajustes y mermas requieren un administrador activo y un motivo. Los pagos se registran como eventos enlazados dentro de la misma tabla.
- La venta completa retira la oferta. La ficha histórica sigue accesible con los permisos originales. El comprador ve el origen y el detalle de su compra, nunca el resto de compradores del lote.
- Se propone alta por invitación administrada en el MVP, sin autorregistro público. Los usuarios invitados permanecen sin acceso operativo hasta tener perfil habilitado. No hay pasarela de pago, devoluciones físicas ni entregas parciales en este diseño.

## 2. Relaciones e integridad

```text
auth.users ── 1 : 0..1 ── profiles
profiles (distribuidor) ── 1 : N ── producers ── 1 : N ── coffee_lots
profiles (distribuidor) ── 1 : N ── coffee_lots ── 1 : N ── quality_assessments
profiles (comprador y vendedor) ── 1 : N ── orders ── 1 : N ── order_items ── N : 1 ── coffee_lots
orders ── 1 : N ── order_status_history
orders ── 1 : N ── payments ── 1 : 0..N ── eventos del mismo pago en payments
inventory_movements (reserva) ── 1 : 0..1 ── cierre en inventory_movements
coffee_lots ── 1 : N ── inventory_movements ── N : 0..1 ── order_items
profiles ── 1 : N ── audit_logs
```

**Ejemplo de aislamiento.** Si el pedido corresponde a A y el lote a B, no existe un valor de `order_items.distributor_id` que pueda satisfacer a la vez las dos claves foráneas de la línea. La base rechazará la mezcla aunque falle una validación de la interfaz. El mismo criterio vincula el productor al lote. Una reserva, liberación o salida debe apuntar a una línea del pedido para ese lote.

### Convenciones del diccionario

- Cada tabla tiene `id uuid` como clave primaria, generado por PostgreSQL con `gen_random_uuid()` salvo en `profiles`. Todas incluyen `created_at timestamptz DEFAULT now()`. En las tablas mutables se añade `updated_at timestamptz DEFAULT now()`, mantenido por la base. Las marcas de tiempo de registro son inmutables. Fechas de negocio en hora de Lima.
- Los campos son obligatorios salvo donde aparece `?`. Textos obligatorios recortados y no vacíos. Una cadena opcional vacía se convierte en `NULL`. Los identificadores del actor provienen de la identidad verificada.
- Todas las FK llevan `ON DELETE RESTRICT` y `ON UPDATE RESTRICT`. Los perfiles, productores y lotes se desactivan o archivan. Las correcciones de historiales se registran sin borrar el original.
- Kg con `numeric(12,3)`, importes en PEN con `numeric(14,2)`. Se rechazan valores no finitos, incluido `NaN`, y entradas con exceso de decimales antes de convertirlas al tipo de destino. El redondeo comercial se hace por línea a dos decimales en PostgreSQL.
- Los valores permitidos, rangos y combinaciones de campos de una fila serán restricciones `CHECK`, `NOT NULL` y claves. Para invariantes entre filas se usarán FK, índices únicos y operaciones transaccionales. Un `CHECK` simple no verifica sumas de otras filas. [Restricciones de PostgreSQL](https://www.postgresql.org/docs/current/ddl-constraints.html) y [tipos numéricos](https://www.postgresql.org/docs/current/datatype-numeric.html).

## 3. Diccionario de las diez tablas

### 3.1. `profiles` · Cuenta y autorización

| Campos adicionales o especiales | Tipo | Regla |
|---|---|---|
| `id` | uuid | PK y FK a `auth.users(id)`. Se reutiliza el UUID de Auth. |
| `full_name` | text | Nombre mostrado |
| `email` | text | Copia del correo verificado de Auth, normalizada y mantenida por el flujo de cuenta. Auth es la autoridad. |
| `phone` | text? | Contacto privado |
| `role` | text | `admin`, `distributor` o `buyer`. Sin valor administrativo por defecto. |
| `is_active` | boolean | Predeterminado `false`. La habilitación es explícita. |
| `updated_at` | timestamptz | Según convención |

La PK garantiza un perfil por identidad. En el alta, la FK solo exige que el usuario exista. El servidor comprueba la verificación del correo antes de habilitar. Si una cuenta tiene productores, lotes o pedidos asociados no se cambia su rol comercial. Se conserva la identidad histórica y se puede inactivar la cuenta. Un administrador no puede cambiar su propio rol ni desactivar al último administrador activo.

### 3.2. `producers` · Productor y procedencia

| Campos | Tipo | Regla |
|---|---|---|
| `distributor_id`, `created_by` | uuid cada uno | Dos FK a `profiles(id)`. Responsable distribuidor y actor creador, respectivamente. |
| `name` | text | Nombre del productor |
| `document_number`, `phone` | text? cada uno | Privados. El documento no identifica globalmente a productores de otros vendedores. |
| `department`, `province`, `district`, `locality` | text cada uno | Ubicación declarada |
| `farm_name` | text? | Finca o parcela |
| `latitude`, `longitude` | numeric(9,6)? cada uno | Ambos nulos o ambos presentes. Latitud de −90 a 90, longitud de −180 a 180. |
| `archived_at` | timestamptz? | Si existe, se impide crear nuevos lotes para ese registro. |
| `updated_at` | timestamptz | Según convención |

Restricción `UNIQUE(id, distributor_id)` como destino de la FK compuesta del lote. El responsable permanece fijo. El nombre y la procedencia referenciados por lotes quedan protegidos frente a sobrescritura. Un cambio posterior de finca se registra por separado para lotes futuros. Se permiten correcciones de contacto. Archivar no impide reconstruir el origen histórico.

### 3.3. `coffee_lots` · Lote, oferta y precio vigente

| Campos | Tipo | Regla |
|---|---|---|
| `code` | text | Único global, normalizado a mayúsculas, sin espacios externos, inmutable. Generación controlada para evitar revelar códigos privados por conflictos. |
| `producer_id`, `distributor_id` | uuid cada uno | FK conjunta a `producers(id, distributor_id)`. El distribuidor también referencia `profiles(id)`. |
| `variety` | text | Variedad recibida |
| `harvest_date` | date? | Como máximo la fecha local de recepción |
| `received_at` | timestamptz | Instante de recepción |
| `process_type` | text | `washed`, `natural`, `honey`. Se muestran como lavado, natural y honey. |
| `received_weight_kg` | numeric(12,3) | Mayor que cero. Se conserva el valor original. |
| `status` | text | `activo` por defecto o `archivado`. Solo archivar sin saldo físico ni reservas ni pedidos abiertos. |
| `price_per_kg` | numeric(14,2)? | Positivo si existe |
| `is_published`, `published_at` | boolean, timestamptz? | Por defecto falso y nulo. Publicado implica estado activo, precio y fecha presentes. Al retirar, la fecha de publicación vigente se limpia y queda auditoría. |
| `notes` | text? | Uso interno |
| `updated_at` | timestamptz | Según convención |

`UNIQUE(id, distributor_id)`. No hay saldo editable. Solo `recibir_lote` crea el lote y su movimiento inicial `entry` en la misma transacción. Para ese lote, `inventory_movements.quantity_kg = coffee_lots.received_weight_kg` en la entrada inicial, sin tolerancia ni redondeo adicional (5.1). El origen, responsable, fechas, proceso, variedad y peso quedan fijados en la recepción. El precio y la visibilidad pueden cambiar sin alterar ventas anteriores.

### 3.4. `quality_assessments` · Evaluaciones sucesivas

| Campos | Tipo | Regla |
|---|---|---|
| `lot_id` | uuid | FK a `coffee_lots(id)` |
| `assessed_by` | uuid | FK a `profiles(id)`. Administrador o distribuidor responsable. |
| `assessed_at` | timestamptz | Fecha de evaluación, predeterminada al instante actual |
| `moisture_percent`, `defect_percent` | numeric(5,2)? cada uno | De 0 a 100 |
| `cupping_score` | numeric(5,2)? | Se propone escala de 0 a 100 cuando se mida |
| `classification`, `observations` | text? cada uno | Clasificación declarada y notas internas |

Múltiples filas por lote. Los campos medibles ausentes siguen nulos. Se propone que cada evaluación contenga al menos una medición, clasificación u observación. Una revisión añade una fila. Se prohíbe presentar una clasificación como certificación automática.

### 3.5. `orders` · Cabecera de pedido

| Campos | Tipo | Regla |
|---|---|---|
| `buyer_id`, `distributor_id` | uuid cada uno | FK separadas a `profiles(id)`. Distintos, con rol de comprador y distribuidor respectivamente. |
| `status` | text | `pendiente` por defecto, `confirmado`, `en_despacho`, `entregado`, `cancelado` |
| `currency` | text | Único valor y predeterminado `PEN` |
| `total_amount` | numeric(14,2) | Positivo e igual a la suma de los subtotales al finalizar la creación |
| `idempotency_key` | uuid | Clave de solicitud conservada en reintentos |
| `updated_at` | timestamptz | Según convención |

`UNIQUE(buyer_id, idempotency_key)` y `UNIQUE(id, distributor_id)`. La fecha del pedido es `created_at`. Las partes, moneda, precio pactado y líneas quedan fijos al crear el pedido. Se rechaza una clave reutilizada con otra composición o cantidades.

### 3.6. `order_items` · Detalle y precio histórico

| Campos | Tipo | Regla |
|---|---|---|
| `order_id`, `lot_id`, `distributor_id` | uuid cada uno | Dos FK compuestas indicadas abajo |
| `quantity_kg` | numeric(12,3) | Mayor que cero |
| `price_per_kg` | numeric(14,2) | Positivo, copiado del precio vigente por la base |
| `subtotal` | numeric(14,2) | Generado y almacenado como `round(quantity_kg * price_per_kg, 2)`. Debe ser positivo. |

- `(order_id, distributor_id) → orders(id, distributor_id)`.
- `(lot_id, distributor_id) → coffee_lots(id, distributor_id)`.
- `UNIQUE(order_id, lot_id)`. Se consolidan cantidades repetidas antes de validar disponibilidad. Cada pedido debe tener al menos una línea y se guarda completo en una sola transacción.
- `UNIQUE(order_id, lot_id, quantity_kg)` sirve de destino para la FK de los movimientos y fija la cantidad de la línea completa.

### 3.7. `inventory_movements` · Libro de inventario

Cada movimiento tiene su propio `id uuid` inmutable. **El ID de la fila de tipo `reservation` es el ID de la reserva.** Una liberación o salida es otra fila que apunta a ese ID. La clave de reintento identifica la solicitud, no identifica la reserva.

| Campos | Tipo | Regla |
|---|---|---|
| `lot_id` | uuid | FK a `coffee_lots(id)`, también para movimientos sin pedido. |
| `order_id` | uuid? | FK compuesta `(order_id, lot_id, quantity_kg) → order_items(order_id, lot_id, quantity_kg)`. Obligatorio solo en `reservation`, `release` y `dispatch`. |
| `movement_type` | text | `entry`, `reservation`, `release`, `dispatch`, `adjustment_in` o `adjustment_out`. |
| `reservation_id` | uuid? | Identificador de la reserva original en la FK compuesta de cierre. Obligatorio solo en `release` y `dispatch`. |
| `reservation_key` | uuid? generado | Copia automática de `id` solamente en una reserva. Nulo en los otros cinco tipos. No editable. |
| `quantity_kg` | numeric(12,3) | Positiva. En `entry` debe ser exactamente el `received_weight_kg` del lote identificado por `lot_id`. En reserva y cierre coincide con el total de la línea. No hay cierres parciales. |
| `performed_by` | uuid | FK a `profiles(id)`. Actor verificado. |
| `is_loss` | boolean | Falso por defecto. Solo puede ser verdadero en `adjustment_out`. |
| `reason` | text? | Obligatorio y no vacío en ambos ajustes, incluidas las mermas. |
| `idempotency_key` | uuid | Compartida por las filas de una operación de pedido. Para altas y ajustes individuales se identifica el reintento por actor y clave. |

#### Garantías declarativas de PostgreSQL

Estas expresiones describen restricciones inmediatas del esquema previsto. No requieren que la RPC valide la referencia para que PostgreSQL rechace una fila incoherente.

| Objeto | Restricción o expresión | Garantía |
|---|---|---|
| Línea de pedido | `UNIQUE (order_id, lot_id, quantity_kg)` en `order_items`, además de la unicidad por pedido y lote | Permite referenciar la cantidad pactada, que permanece inmutable. |
| Movimiento comercial | `FOREIGN KEY (order_id, lot_id, quantity_kg) REFERENCES order_items(order_id, lot_id, quantity_kg) MATCH SIMPLE` | La reserva y sus cierres deben tener la cantidad exacta de la línea. Sustituye a la FK comercial de dos columnas. |
| Forma del movimiento | `CHECK ((movement_type IN ('reservation','release','dispatch')) = (order_id IS NOT NULL))` | Solo esas tres clases llevan pedido. |
| Forma del cierre | `CHECK ((movement_type IN ('release','dispatch')) = (reservation_id IS NOT NULL))` y `CHECK (reservation_id IS NULL OR reservation_id <> id)` | Todo cierre lleva una referencia distinta de su propio ID. El resto de las filas carece de referencia. |
| Clave de la reserva | `reservation_key uuid GENERATED ALWAYS AS (CASE WHEN movement_type = 'reservation' THEN id ELSE NULL END) STORED` | Solo una reserva posee una clave referenciable no nula. Nadie puede escribir a mano la clave de una entrada o ajuste para simular una reserva. |
| Clave de destino | `UNIQUE (reservation_key, order_id, lot_id, quantity_kg)` en `inventory_movements` | Clave única completa, no parcial, con nulos distintos por defecto. Es el destino de la autorreferencia. |
| Cierre → reserva | `FOREIGN KEY (reservation_id, order_id, lot_id, quantity_kg) REFERENCES inventory_movements(reservation_key, order_id, lot_id, quantity_kg) MATCH SIMPLE` | Las cuatro columnas tienen que coincidir en **una misma fila**. Una entrada, una liberación u otro despacho nunca pueden ser destino. |
| Una reserva por línea | Índice único `(order_id, lot_id) WHERE movement_type = 'reservation'` | Una segunda reserva de la misma línea falla aun con otra clave de reintento. |
| Un solo cierre por reserva | Índice único `(reservation_id) WHERE reservation_id IS NOT NULL` | Liberación y despacho compiten por la misma clave. Se excluyen de la clave el tipo de cierre, su ID y la clave de reintento. |

**Por qué no hay un hueco por valores nulos.** `movement_type`, `lot_id` y `quantity_kg` son obligatorios. Los dos controles de forma obligan a completar `order_id` y `reservation_id` en cada cierre. Por tanto, sus cuatro columnas de origen están presentes. En los movimientos que no cierran una reserva, `MATCH SIMPLE` permite omitir la autorreferencia. La FK a la línea sigue vigente en las reservas y la FK simple de lote sigue vigente en todos los movimientos. Se aplican las restricciones de borrado y actualización de la sección 2. No se usa un índice parcial como destino de una FK.

**Competencia entre transacciones.** Si una liberación y un despacho intentan cerrar R1, el índice único obliga a esperar por la fila no confirmada que causa el conflicto. Si la primera transacción confirma, la segunda inserción incompatible falla por unicidad (`23505`). Si revierte, la otra puede continuar tras revalidar las reglas de estado. En ambos casos hay como máximo un cierre confirmado. La operación ordinaria ya serializa el pedido según 5.1. El índice protege también ante un error en ese flujo. Un conflicto se revierte por completo, sin omitir el movimiento y avanzar el estado.

Una reserva queda **abierta** mientras no tenga cierre, **liberada** con `release` o **despachada** con `dispatch`. La existencia de un cierre cuando el pedido se cancela o se entrega, la disponibilidad agregada y la autorización se validan en la transacción de 5.1. La unicidad por sí sola garantiza como máximo un cierre, sin obligar a cerrar todas las reservas desde el inicio.

Ejemplo ficticio. P1 reserva 12 kg de L1 con ID R1. Un cierre de 11 kg, de otra línea o que apunte al ID de una entrada debe fallar por referencia inválida. Si ya se confirmó un cierre de 12 kg para R1, un segundo cierre válido en los demás campos falla por unicidad. R2, de otro pedido sobre L1, conserva su límite independiente.

Fundamento en PostgreSQL sobre [columnas generadas](https://www.postgresql.org/docs/current/ddl-generated-columns.html), [claves foráneas y nulos](https://www.postgresql.org/docs/current/ddl-constraints.html) y [unicidad concurrente](https://www.postgresql.org/docs/current/index-unique-checks.html).

Solo el administrador autorizado puede ajustar o registrar una merma. Se conservan motivo, responsable, fecha y auditoría en la misma transacción. No se puede consumir stock reservado.

### 3.8. `payments` · Eventos financieros inmutables

La tabla conserva el registro original y sus eventos en filas distintas. **`event_type` sustituye a la antigua columna ambigua `status` de pagos.** El estado del pago se calcula al consultar su historial. No se actualiza el original. Los estados de `orders` siguen siendo independientes.

| Campos | Tipo | Regla |
|---|---|---|
| `order_id` | uuid | FK a `orders(id)`. |
| `original_payment_id` | uuid? | FK `(order_id, original_payment_id) → payments(order_id, id)`. Nulo solo en el original, nunca igual al propio ID. |
| `event_type` | text | Uno de los cinco eventos de la tabla siguiente. |
| `amount` | numeric(14,2) | Positivo, en PEN. En una devolución es solo la cantidad devuelta en ese evento. |
| `method` | text | `efectivo`, `transferencia` u `otro`. Cada hijo conserva el método del original. |
| `paid_at` | timestamptz? | Fecha efectiva obligatoria en confirmación y devoluciones. Nula en registro y anulación. Siempre se conserva `created_at`. |
| `recorded_by` | uuid | FK a `profiles(id)`. Actor de ese evento. |
| `reference`, `reason` | text? cada uno | Referencia interna opcional. Motivo obligatorio y no vacío para anular o devolver. |
| `idempotency_key` | uuid | Una clave por evento y pedido, estable en reintentos. |

`UNIQUE(order_id, id)` y `UNIQUE(order_id, idempotency_key)`. El `CHECK` de forma exige `(event_type = 'registro') = (original_payment_id IS NULL)`. Todo evento posterior apunta directamente a un `registro` del mismo pedido, nunca a una confirmación, anulación o devolución. La operación controlada y el disparador de 5.2 verifican esta relación, el importe y el método. En el MVP, registrar y confirmar son dos operaciones explícitas, incluso si el dinero ya se recibió.

| Evento persistido | Estado previo permitido | Importe del evento | Estado derivado resultante |
|---|---|---|---|
| `registro` | Sin original | Importe declarado | `pendiente` |
| `confirmacion` | `pendiente` | Exactamente el original | `confirmado` |
| `anulacion` | Solo `pendiente` | Importe original como referencia, sin movimiento de dinero | `anulado` |
| `devolucion_parcial` | `confirmado` o `devuelto_parcial` | Mayor que cero y menor que el remanente cobrado | `devuelto_parcial` |
| `devolucion_total` | `confirmado` o `devuelto_parcial` | Exactamente el remanente cobrado | `devuelto_total` |

El servidor distingue automáticamente las dos clases de devolución por el importe y el remanente bajo bloqueo. Una devolución total puede devolver todo en un paso o completar varias parciales. Los estados `anulado` y `devuelto_total` son finales. El original y todos los eventos aceptados permanecen en el historial. La sección 5.2 define el efecto de cada operación y la respuesta a intentos incompatibles.

### 3.9. `order_status_history` · Historial de pedidos

| Campos | Tipo | Regla |
|---|---|---|
| `order_id` | uuid | FK a `orders(id)` |
| `previous_status` | text? | Nulo solo al crear el pedido |
| `new_status` | text | Estados de `orders`. El par debe pertenecer al flujo de la sección 5. |
| `changed_by` | uuid | FK a `profiles(id)` |
| `idempotency_key` | uuid | Clave de la transición, compartida con sus movimientos. `UNIQUE(order_id, idempotency_key)`. |
| `note` | text? | Motivo obligatorio en cancelación, de uso interno |

`UNIQUE(order_id, new_status)` es válido por el flujo sin retornos. El estado previo se obtiene del pedido bloqueado. La transición y su historial se confirman juntos. No se admiten actualizaciones o borrados de filas históricas.

### 3.10. `audit_logs` · Auditoría

| Campos | Tipo | Regla |
|---|---|---|
| `actor_id` | uuid? | FK a `profiles(id)`. Nulo únicamente para un evento de sistema documentado, como el alta inicial. |
| `action` | text | Identificador de acción fijado por la operación autorizada |
| `entity_type` | text | Nombre permitido entre las otras nueve tablas |
| `entity_id` | uuid | Identificador de la fila afectada. Referencia polimórfica validada por la operación, sin FK genérica. |
| `metadata` | jsonb | Objeto por defecto `{}`. Lista permitida de atributos por acción, sin contraseñas, tokens, datos bancarios o copias de perfiles. |

Solo inserción desde la operación que se audita. Una modificación sensible y su registro se guardan juntos. Para cambios de rol se guardan rol anterior y nuevo, para ajustes y pagos se referencia el evento que contiene el motivo. Solo un administrador activo consulta esta tabla.

## 4. Índices

Toda PK y restricción `UNIQUE` de la sección 3 incluye su índice. No se duplicarán. Las parejas únicas con `id` se mantienen porque las FK compuestas requieren una clave de destino compatible. Los índices siguientes son B-tree salvo que se indique otro tipo.

| Tabla | Índices adicionales y finalidad |
|---|---|
| `profiles` | La PK basta para identidad y autorización. No se consulta por contraseña o correo local para autenticar. |
| `producers` | `(distributor_id, name)` para el listado del responsable. |
| `coffee_lots` | `(distributor_id, received_at DESC)` para inventario y `(producer_id, distributor_id)` para procedencia. `(published_at DESC, id) WHERE is_published AND status = 'activo'` para la oferta. |
| `quality_assessments` | `(lot_id, assessed_at DESC, created_at DESC, id)` para historia y última evaluación. |
| `orders` | `(buyer_id, created_at DESC)` y `(distributor_id, created_at DESC)` para pedidos por parte y periodo. |
| `order_items` | `(lot_id, order_id)` para rastrear pedidos desde el lote. El índice único existente cubre la búsqueda inversa. |
| `inventory_movements` | `(lot_id, created_at, id)` para reconstruir el saldo y el historial. Índices únicos parciales descritos debajo. |
| `payments` | `(order_id, created_at, id)` y `(order_id, original_payment_id)` para el historial y las devoluciones. |
| `order_status_history` | Los índices únicos por pedido y estado y por pedido y clave de reintento cubren el historial. Máximo de cuatro pasos por pedido. |
| `audit_logs` | `(entity_type, entity_id, created_at DESC)` y `(actor_id, created_at DESC)` para revisión por registro o responsable. |

Índices únicos parciales adicionales, con el predicado previsto para cada uno.

| Tabla | Columnas únicas | Predicado |
|---|---|---|
| `inventory_movements` | `(lot_id)` | `movement_type = 'entry'`. Como máximo una entrada por lote. La creación conjunta y la igualdad de peso se detallan en 5.1 y 7.4. |
| `inventory_movements` | `(order_id, lot_id)` | `movement_type = 'reservation'` |
| `inventory_movements` | `(reservation_id)` | `reservation_id IS NOT NULL`. Un solo cierre de cualquier tipo por reserva. No incluir `movement_type` en la clave. |
| `inventory_movements` | `(performed_by, idempotency_key)` | `order_id IS NULL`. Entradas y ajustes son operaciones individuales. |
| `payments` | `(original_payment_id)` | `event_type IN ('confirmacion','anulacion')`. Una sola decisión por original. Ambos eventos comparten la misma clave única. |
| `payments` | `(original_payment_id)` | `event_type = 'devolucion_total'`. Una sola devolución final por original. Las parciales se validan por su importe acumulado en 5.2. |

Los índices por actor de todas las tablas y los de búsqueda avanzada quedan sujetos a medición posterior. En el MVP no se almacenan saldos en caché ni se indexan todos los campos posibles.

## 5. Transacciones e invariantes de negocio

### 5.1. Pedido e inventario

#### Recepción del lote y entrada inicial

**Parámetro de peso de `recibir_lote`** — `p_received_weight_kg text`, obligatorio tanto en la RPC pública como en la función privada delegada. La aplicación conserva el texto del formulario y lo envía como cadena JSON, por ejemplo `"12.3450"`. El envoltorio lo entrega intacto, sin pasar por `Number`, coma flotante ni conversiones numéricas. Así se puede detectar incluso un cuarto decimal igual a cero. El cliente no envía una segunda cantidad para la entrada.

**Validación previa a la conversión.** Tras autorizar al responsable y comprobar al productor, la función privada aplica estas reglas al texto original, incluso en una llamada directa.

1. Rechazar nulos y cadenas vacías. Admitir solo dígitos del 0 al 9 en la parte entera y, opcionalmente, un punto seguido de dígitos. Rechazar signos, espacios, notación científica y valores no finitos como `NaN`, `Infinity` y `-Infinity`.
2. Si hay punto, exigir de uno a tres dígitos después de él. Contar también los ceros finales. Rechazar cualquier exceso sin truncar ni redondear.
3. Exigir al menos un dígito distinto de cero en el peso completo y como máximo nueve dígitos enteros sin contar ceros iniciales. Con ello se admite el intervalo de `0.001` a `999999999.999` kg. Si falla una regla, rechazar antes de convertir o insertar.

**Registro de la recepción**

1. Solo tras superar las validaciones, convertir el texto una vez a `numeric(12,3)` para `coffee_lots.received_weight_kg`.
2. En una sola transacción, insertar el lote en `coffee_lots` y tomar de la fila insertada su `id` y su `received_weight_kg`. En la siguiente sentencia, insertar exactamente un movimiento `entry` con ese `lot_id` y ese mismo valor en `quantity_kg`, sin recalcularlo ni redondearlo.
3. Confirmar solo si ambas inserciones producen una fila cada una y los pesos coinciden exactamente. Si falla cualquiera de las dos, falta una fila o hay una discrepancia, revertir la operación completa, incluida la auditoría. Un reintento idéntico autorizado devuelve la recepción existente sin duplicar el lote ni la entrada.

PostgreSQL descarta los modificadores de precisión y escala al [declarar argumentos de una función](https://www.postgresql.org/docs/current/sql-createfunction.html). Una [conversión a una escala fija](https://www.postgresql.org/docs/current/datatype-numeric.html) puede redondear el valor. Por eso el contrato conserva el texto hasta terminar la validación.

El índice de la sección 4 impide una segunda entrada. La condición de inserción de 7.4 comprueba el peso para ambos roles autorizados. La [transacción de recepción](https://www.postgresql.org/docs/current/tutorial-transactions.html) exige que se guarden ambas filas juntas. El saldo físico inicial cuenta únicamente el movimiento `entry`. El peso guardado en el lote conserva el dato de origen y no se suma de nuevo.

#### Transiciones del pedido

| Desde | Hasta | Actor permitido | Efecto atómico |
|---|---|---|---|
| Sin pedido | `pendiente` | Comprador activo para sí mismo | Validar vendedor, lotes, cantidades, disponibilidad y precios. Insertar pedido, líneas e historial. Sin reserva. |
| `pendiente` | `confirmado` | Distribuidor vendedor o administrador | Revalidar disponibilidad, perfiles y lotes. Reservar todas las líneas o ninguna. |
| `pendiente` | `cancelado` | Comprador titular, vendedor o administrador | Registrar motivo. Sin movimiento. |
| `confirmado` | `cancelado` | Vendedor o administrador | Exigir cobro neto cero y ningún pago pendiente. Liberar exactamente las reservas de ese pedido. |
| `confirmado` | `en_despacho` | Vendedor o administrador | Mantener reservas. Sin salida física adicional. |
| `en_despacho` | `entregado` | Vendedor o administrador | Una salida por reserva, actualizar estado, retirar oferta si corresponde y registrar historial. |

No se permiten otras transiciones. `entregado` y `cancelado` son finales. No se modifica el precio acordado. Si la oferta se retiró antes de confirmar, el pedido sigue pendiente y solo podrá confirmarse tras una nueva publicación que respete el precio pactado. También se podrá cancelar.

| Saldo en kg | Cálculo acumulado por lote |
|---|---|
| Físico | Entrada inicial + ajustes positivos − ajustes negativos − despachos |
| Reservado | Reservas − liberaciones − despachos |
| Disponible | Físico − reservado |
| Vendido | Despachos |
| Merma | Suma de ajustes negativos con `is_loss = true`. Ya está descontada en el físico. |

#### Protocolo obligatorio para stock y estado del pedido

1. Autorizar la acción y comprobar su ámbito. Para un pedido existente, bloquear la fila de `orders` con `FOR UPDATE`. Tras la espera, revalidar el actor, el estado y el historial. Si el mismo actor repite la clave y la misma operación, devolver el resultado autorizado ya registrado. Si cambia el contenido, rechazar. Un comprador solo cancela su pendiente. Si la política ya no permite bloquearlo, resolver un reintento mediante lectura autorizada del historial, sin nueva escritura.
2. Para modificar el inventario de lotes existentes, bloquear las filas de `coffee_lots` en orden ascendente de UUID, siempre después del pedido cuando exista. Ajustes y mermas también se serializan por lote. No se toma un bloqueo de pedido después de uno de lote. Los libros inmutables se consultan sin pedirles permisos de actualización.
3. En `READ COMMITTED`, volver a consultar líneas, movimientos y saldos en una sentencia posterior a adquirir los bloqueos. Confirmar solo si **todas** las líneas tienen disponibilidad. Para cancelar un confirmado o entregar, exigir una reserva abierta por cada línea y validar la igualdad de pedido, lote y kg. Cancelar un pendiente no crea movimiento. Desde `en_despacho` solo se permite entregar.
4. Registrar todas las filas, el estado, su historial, el cambio de publicación que corresponda y la auditoría dentro de la misma transacción. Un conflicto de unicidad, una referencia inválida o una línea sin stock revierte el conjunto. Nunca omitir una fila conflictiva y continuar. Ante interbloqueo o error de serialización, reintentar la operación completa con la misma clave y límite de intentos.
5. Mantener `0 ≤ reservado ≤ físico`. La merma y los demás ajustes negativos se limitan a los kg disponibles. Al entregar disminuyen a la vez físico y reservado. Si el disponible cae a cero por reservas, la oferta se oculta hasta una posible liberación. Al agotar el físico se retira la publicación. Se mantienen los lotes y la trazabilidad histórica con los permisos de la sección 7.3.

**Carreras previstas.** Si dos pedidos compiten por el mismo lote, el segundo recalcula el disponible después de esperar. Si dos peticiones compiten por el mismo pedido, la segunda encuentra el estado actualizado. El índice por reserva es una defensa adicional aun si ambas peticiones usan claves diferentes. Una cancelación y un avance a despacho no pueden ganar simultáneamente.

[Orden de bloqueos](https://www.postgresql.org/docs/current/explicit-locking.html), [visibilidad de transacciones](https://www.postgresql.org/docs/current/transaction-iso.html) e [índices únicos parciales de PostgreSQL](https://www.postgresql.org/docs/current/indexes-partial.html).

### 5.2. Pagos, devoluciones y saldo

#### Solo se anula un pago pendiente

**Decisión propuesta.** Un registro pendiente aún no acredita un cobro. Si se registró por error y no se recibió dinero, el administrador o el vendedor del pedido podrá anularlo con motivo, sin cambiar el neto ni el saldo. Si ya se recibió dinero, corresponde confirmarlo. La confirmación deja constancia del ingreso y excluye para siempre la anulación de ese original. Permitir anularlo haría desaparecer el cobro del neto sin dejar constancia de una salida de dinero.

Para reducir un cobro confirmado se exige una devolución efectiva, parcial o total, vinculada al original, con importe, fecha efectiva, responsable y motivo. CaféTrack registra el hecho comunicado por el operador autorizado. Sin pasarela de pago, no ejecuta ni verifica la transferencia de fondos. Si se confirmó por error un dinero que nunca ingresó, se conserva el historial y se remite el caso a revisión administrativa. No se simula una devolución ni se ajusta automáticamente el saldo. Una eventual vía de rectificación requeriría aprobación aparte.

Ante una nueva solicitud de anulación por un actor autorizado, un original confirmado sin devoluciones produce `PAGO_YA_CONFIRMADO`. Tras cualquier devolución se mantiene `PAGO_CON_DEVOLUCIONES`. En ambos casos se rechaza la operación sin evento financiero, cambio de saldo ni auditoría de éxito. Nunca se genera una devolución automática.

| Secuencia para el pago P1 | Estado derivado | Cobro neto de P1 |
|---|---|---:|
| Registro y confirmación de S/ 100 | `confirmado` | S/ 100 |
| Intento de anular P1 antes de devolver dinero | Rechazado con `PAGO_YA_CONFIRMADO`. Sigue `confirmado`. | S/ 100 |
| Devolución de S/ 30 | `devuelto_parcial` | S/ 70 |
| Nuevo intento de anular P1 | Rechazado con `PAGO_CON_DEVOLUCIONES`. Sigue `devuelto_parcial`. | S/ 70 |
| Solo si se restituye el saldo y se documenta una nueva devolución de S/ 70 | `devuelto_total` | S/ 0 |

En un pedido de S/ 100 sin otros pagos, al devolver S/ 30 quedan S/ 70 cobrados y S/ 30 exigibles. El intento de anulación deja intactos los tres eventos aceptados hasta entonces. Tras devolver los S/ 70 restantes, el neto es cero y el saldo exigible vuelve a S/ 100 mientras el pedido siga vigente. Cancelar el pedido es una operación distinta, sujeta a 5.1.

#### Qué protege el esquema y qué protege la transacción

| Mecanismo en PostgreSQL | Alcance |
|---|---|
| `CHECK` y campos obligatorios | `event_type` se limita a los cinco valores de 3.8. Importe positivo y finito en PEN. Solo el registro inicial tiene `original_payment_id` nulo. Se exige motivo para anular o devolver. |
| FK compuesta e identidad | `(order_id, original_payment_id)` referencia `payments(order_id, id)`. Impide enlazar otro pedido. El control de inserción comprueba además que sea el evento raíz `registro`, que el método coincida y que el actor esté autorizado. |
| Unicidad por solicitud | `UNIQUE(order_id, idempotency_key)`. Un reintento idéntico autorizado recupera el resultado existente. Una clave reutilizada para otros datos produce conflicto. |
| Decisión única por original | Índice único parcial `(original_payment_id) WHERE event_type IN ('confirmacion','anulacion')`. El ID es obligatorio en ambos casos. Se impiden dos confirmaciones, dos anulaciones o una de cada tipo incluso con distintas claves de solicitud. Incluir el tipo en la clave permitiría las dos decisiones contradictorias. |
| Última devolución | Índice único parcial `(original_payment_id) WHERE event_type = 'devolucion_total'`. Impide duplicar el cierre por devolución. |
| Control entre filas | Un disparador obligatorio `BEFORE INSERT FOR EACH ROW` en `payments` valida las transiciones y sumas bajo el bloqueo del pedido. Los índices no exigen una confirmación previa a la devolución ni limitan la suma de las parciales. |

**Protocolo del disparador.** La futura función de validación será privada, `VOLATILE`, de invocador y sin firma RPC. Trabajará bajo las políticas de `ct_ops`, sin elevar privilegios. Solo el propietario de despliegue administra el disparador. Las operaciones de aplicación no podrán desactivarlo, alterar o borrar filas ni cambiar el modo de replicación.

1. Exigir el aislamiento previsto `READ COMMITTED` y un evento por operación. Si se cambia de aislamiento, rechazar hasta validar un protocolo equivalente. Tomar o conservar el bloqueo del pedido antes de leer los importes. Si la fila no existe, no es visible o el actor no puede operar, denegar.
2. Ejecutar una **consulta separada después del bloqueo** para leer el original, sus eventos y el neto del pedido. La función debe ver todos los eventos del pedido autorizado. La política de lectura interna debe depender del pedido y no del autor del evento, para incluir también los registros de otros operadores autorizados. Ante una referencia inaccesible, incompleta o incoherente, rechazar. Las validaciones no se basan en el orden de las fechas que aporte el usuario.
3. Para confirmar o anular, exigir que el original siga pendiente, sin eventos posteriores, y que el importe coincida con el original. Confirmar requiere fecha efectiva de cobro y un neto resultante del pedido menor o igual a su total. Anular requiere motivo y `paid_at` nulo. Tras anular se rechaza cualquier nuevo evento sobre ese original.
4. Para devolver, exigir una confirmación vigente sin anulación. Sean C su importe y D las devoluciones previas. Exigir `0 < nuevo_importe AND D + nuevo_importe <= C`. Si la suma llega a C, el evento debe ser `devolucion_total`. Si queda por debajo, debe ser `devolucion_parcial`. Rechazar un tipo incompatible con el cálculo. La RPC recibe la intención de devolver y determina el tipo bajo el mismo bloqueo.
5. Si fallan las validaciones, revertir. Si pasan, guardar el evento y la auditoría en la misma transacción. La función controlada resuelve reintentos antes de insertar. No se confía en capturar un error de unicidad y seguir escribiendo.

Si dos devoluciones de S/ 40 con claves distintas compiten por un remanente de S/ 70, una deja S/ 30 y la otra debe fallar tras releerlo. Si compiten confirmación y anulación de un pendiente, solo una puede persistir. Si la primera transacción revierte, la otra vuelve a comprobar el estado. En un pago ya confirmado, la anulación siempre falla, incluso si llega antes que la primera devolución. La devolución se evalúa por su propio importe y autorización.

Referencias de PostgreSQL sobre [índices únicos parciales](https://www.postgresql.org/docs/current/indexes-partial.html), [visibilidad en disparadores](https://www.postgresql.org/docs/current/trigger-datachanges.html), [consultas de funciones volátiles](https://www.postgresql.org/docs/current/xfunc-volatility.html) y [aislamiento de transacciones](https://www.postgresql.org/docs/current/transaction-iso.html).

**Bloqueo único por pedido.** Toda operación financiera y toda cancelación adquieren primero el mismo bloqueo `FOR UPDATE` sobre `orders`. No se bloquean filas de `payments` con `FOR UPDATE` ni se otorga `UPDATE` sobre el libro. PostgreSQL exige permiso de actualización incluso para las lecturas con ese bloqueo. El pedido común también protege contra dos confirmaciones de **pagos distintos** que, juntas, superen el total. [Privilegios de PostgreSQL](https://www.postgresql.org/docs/current/ddl-priv.html).

- Autorizar al administrador o al vendedor del pedido. Releer después de obtener el bloqueo el estado del pedido, las claves ya utilizadas y los eventos del original. Primero reconocer el reintento de la misma operación, luego evaluar una transición nueva. Una clave ya utilizada con actor, acción, pedido, original o datos diferentes dentro de su ámbito no permite crear otro evento ni revelar información ajena.
- Aceptar operaciones financieras en pedidos confirmados, en despacho o entregados. Para confirmar, el nuevo cobro neto del pedido no debe exceder su total. Para devolver, el importe no debe superar el remanente del original. Solo anular originales pendientes. Registrar el evento y su auditoría juntos. Una cancelación exige neto cero y ningún pago pendiente. No se registran nuevos pagos en pedidos cancelados.
- Para calcular el neto, agrupar primero por `(order_id, COALESCE(original_payment_id, id))`. En cada grupo contar una sola confirmación y sumar los importes de las devoluciones parciales y totales una sola vez. No sumar los registros iniciales ni multiplicar filas al unir pagos con líneas de pedido. No resolver historiales inválidos ocultando importes negativos.

| Cálculo | Regla exacta |
|---|---|
| C | Importe de la única confirmación del original, o cero si falta |
| D | Suma de `devolucion_parcial` y `devolucion_total` del original, o cero si faltan |
| Neto del original | `C − D`, siempre `0 ≤ D ≤ C`. Registro y anulación aportan cero. En un pendiente o anulado, `C = D = 0`. Una anulación nunca pone a cero un cobro. |
| Neto del pedido | Suma de los netos por original, entre cero y el total del pedido |
| Saldo exigible | Total histórico menos neto del pedido. Para un pedido cancelado, cero y se conserva el total histórico. |

Ejemplo ficticio en PEN para un pedido de S/ 100. En las cuatro primeras filas se sigue el mismo pago original.

| Evento | Importe | Neto acumulado del pedido | Saldo exigible |
|---|---:|---:|---:|
| Registro P1 | 80 | 0 | 100 |
| Confirmación de P1 | 80 | 80 | 20 |
| Devolución parcial de P1 | 25 | 55 | 45 |
| Devolución total del remanente de P1 | 55 | 0 | 100 |
| Registro P2 | 60 | 0 | 100 |
| Anulación de P2 pendiente por error de registro | 60 | 0 | 100 |
| Registro P3 y su confirmación, dos filas por 60 | 60 cada una | 60 | 40 |
| Intento rechazado de anular P3, sin nueva fila | — | 60 | 40 |
| Devolución total efectiva de P3 | 60 | 0 | 100 |

Un reintento idéntico de la devolución de S/ 25 devuelve el resultado registrado sin añadir otra fila. Devolver dinero nunca reingresa café automáticamente.

## 6. Identidad y asignación de roles

1. **Alta inicial.** Crear en el futuro el primer administrador mediante un procedimiento controlado de mantenimiento, por UUID de Auth confirmado y con auditoría. Solo si no existe administrador. Sin endpoint público de inicialización. Deshabilitar el procedimiento tras el alta.
2. **Invitación.** Un administrador activo inicia la invitación desde el servidor. El servicio administrativo de Auth queda aislado del cliente web y de las consultas ordinarias. El rol elegido se valida en el servidor y en PostgreSQL. Nunca se toma de `user_metadata`, del formulario de perfil ni de datos modificables por el invitado. La operación de Auth y el alta de perfil pueden fallar por separado. Si falta el perfil o está inactivo, se deniega el acceso y se permite reintentar por el mismo UUID.
3. **Sesión.** Acceso con correo y contraseña mediante Supabase Auth. El servidor verifica la identidad en cada petición protegida y gestiona la renovación de cookies. Se validan las credenciales del token mediante `getClaims()` y se consulta Auth mediante `getUser()` cuando hace falta el estado actual de la cuenta. Se evitan cachés compartidas en respuestas privadas. Una redirección del panel solo orienta la navegación.
4. **Autorización.** Leer rol y actividad de `profiles` en cada operación. El administrador puede modificar roles admisibles de otros perfiles, nunca su propio privilegio. Serializar las decisiones administrativas que afecten al último administrador activo. Ante cambio de rol, invalidar sesiones anteriores y exigir nueva autenticación antes de habilitar el nuevo privilegio. Inactivar un perfil bloquea la siguiente operación aunque el JWT aún no haya expirado.
5. **Claves.** La aplicación normal propaga la sesión del usuario con clave publicable. Una clave secreta administrativa, si se necesita para invitaciones, se limita al servidor de Auth. No se empleará para consultas de negocio, pruebas de aislamiento o suplantación de usuarios. No incluir contraseñas, cookies ni tokens en logs.
6. **Cierre.** Cerrar sesión en Auth y eliminar cookies. Para evitar confiar en un token firmado cuya sesión ya se cerró, el diseño comprueba que su `session_id` aún corresponde al mismo usuario en `auth.sessions` mediante un auxiliar interno de lectura mínima. La forma de acceso y su validación pendiente se detallan en 6.1.

Referencias de Supabase para [sesiones y revocación](https://supabase.com/docs/guides/auth/sessions), [cliente de servidor](https://supabase.com/docs/guides/auth/server-side/creating-a-client) y [administración de usuarios](https://supabase.com/docs/reference/javascript/auth-admin-createuser).

### 6.1. Compatibilidad con Supabase alojado

**Resultado de la verificación documental.** Supabase permite correlacionar el `session_id` del JWT con `auth.sessions.id` y comprobar la baja de una sesión. Sin embargo, la [guía oficial sobre permisos de roles personalizados](https://supabase.com/kb/troubleshooting/permission-errors-when-granting-custom-roles-access-to-the-auth-schema-9e32e7) indica que, en el servicio alojado, `postgres` tiene uso de `auth` sin opción de delegarlo. Un intento de conceder `USAGE` sobre ese esquema puede terminar sin error aparente y sin conceder el permiso. Incluso teniendo acceso de columna o ejecución, un rol personalizado puede no resolver `auth.sessions`, `auth.uid()` o `auth.jwt()`. La revisión 2 dependía de ese acceso para ambos roles técnicos. Se elimina esa dependencia.

**Propuesta sujeta a S22.** Usar un único auxiliar privado mínimo, patrón documentado por Supabase para lecturas acotadas de Auth. No requiere otra tabla, rol nuevo ni servicio externo.

- `private.session_actor_id()` será propiedad del rol gestionado `postgres`, con `SECURITY DEFINER`, `STABLE`, `search_path = ''` y nombres de objetos calificados. No recibe argumentos, no admite SQL dinámico, no tiene efectos de escritura y no lee las tablas de negocio. Es la única excepción de ejecución elevada con ese propietario en el flujo ordinario. El propietario no presta sus privilegios a las operaciones de negocio.
- Únicamente `ct_identity` y `ct_ops` reciben ejecución de esta firma entre los roles de aplicación. Se retira cualquier permiso de `PUBLIC`, `anon`, `authenticated` y `service_role` sobre ella. Ningún envoltorio público la exporta. La cuenta de despliegue controla la definición. El esquema `private` queda fuera de los esquemas expuestos.
- La pasarela valida el JWT, incluida su vigencia. El auxiliar lee exclusivamente la identidad y los atributos de **esa petición**. Requiere actor autenticado no anónimo, UUID de usuario y `session_id` válidos, y una fila de `auth.sessions` que coincida simultáneamente por ID de sesión y usuario. No basta con encontrar cualquier otra sesión del mismo usuario. Devuelve solo ese UUID de usuario o nulo. Datos ausentes, mal formados, errores de permisos o falta de coincidencia nunca conceden acceso.
- El auxiliar de `ct_identity` consulta a continuación el perfil activo del actor. La existencia de una fila en Auth por sí sola no verifica firma, expiración, permisos ni todas las reglas temporales de sesión. Supabase puede aplicar ciertos límites al renovar la sesión. No se promete revocación instantánea de una transacción ya iniciada. La siguiente petición tras desaparecer la sesión debe fallar aunque quede otra sesión del usuario.

**Prueba obligatoria para aceptar la Fase 2 (S22).** Tras la autorización de implementación, comprobar `private.session_actor_id()` en un proyecto Supabase alojado de pruebas con los permisos exactos de 7.1. Verificar el acceso mínimo del propietario, la ejecución por ambos roles técnicos y la denegación al cliente. Probar por la Data API una lectura protegida y una operación autorizada antes y después de cerrar una de dos sesiones del mismo usuario. Repetir las solicitudes con el JWT aún vigente de la sesión cerrada. Tras desaparecer esa sesión de Auth, no se deben obtener datos ni producir cambios. La segunda sesión debe seguir funcionando. Usar solicitudes nuevas para distinguir la autorización de una respuesta por reintento. Una simulación local o una prueba como propietario no sustituye este requisito.

**Si S22 falla o no se puede ejecutar**, mantener cerrado el acceso protegido y bloquear la aceptación de la fase. Documentar el entorno, el paso afectado, los permisos efectivos, el resultado esperado y el observado o el impedimento, sin guardar secretos. Comunicar el bloqueo y solicitar autorización expresa antes de cambiar la garantía de seguridad. No ampliar privilegios, conceder acceso directo a Auth, cambiar membresías ni recurrir a una clave privilegiada para superar la prueba.

No hay alternativa automática. Confiar solo en el JWT y el perfil activo permitiría que un token de una sesión cerrada siguiera autorizando hasta expirar. Limitar la comprobación a Next.js dejaría fuera las llamadas directas a la Data API. Ninguna opción satisface S03 y S22.

Véanse [sesiones de Supabase](https://supabase.com/docs/guides/auth/sessions) y [validación de JWT](https://supabase.com/docs/guides/auth/jwts).

## 7. RLS y permisos efectivos

### 7.1. Una única vía de escritura

**Las diez tablas se consultan bajo RLS y solo se modifican mediante funciones controladas.** Esto incluye al administrador de CaféTrack. Ningún endpoint de tabla, petición del navegador ni sesión SQL de aplicación puede hacer escrituras directas. Las matrices de 7.3 y 7.4 se aplican a identidades PostgreSQL distintas.

| Identidad de PostgreSQL | Lectura de tablas | Escritura directa desde el cliente | Funciones |
|---|---|---|---|
| `PUBLIC` y `anon` | Ninguna de negocio | Ninguna | Sin ejecución de funciones de CaféTrack |
| `authenticated`, incluido el administrador funcional | Solo columnas y filas de 7.3 | Ninguna en las diez tablas. Sin privilegios ni políticas de escritura. | Solo firmas habilitadas, siempre sujetas al actor de la sesión |
| `ct_identity` | Perfil propio activo y resultado del auxiliar de sesión | No puede iniciar sesión ni escribir | Dueño del auxiliar de identidad |
| `ct_ops` | Solo lecturas necesarias de 7.4 bajo RLS | No puede iniciar sesión. Sus permisos internos solo se ejercen dentro de las funciones autorizadas. | Dueño de las operaciones privadas |
| Propietario de despliegue | Mantenimiento controlado | No se entrega a la aplicación ni a usuarios | Propietario de tablas y envoltorios sin elevación. Inicialización única, restringida y auditada. |

Aplicar RLS y `FORCE ROW LEVEL SECURITY` a las diez tablas. En ellas retirar a `PUBLIC`, `anon` y `authenticated` cualquier privilegio general, por columna, heredado o por defecto de escritura. Sin `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `TRIGGER`, `REFERENCES`, propiedad de objetos ni `CREATE` en los esquemas de la aplicación. Sin políticas de tipo `ALL` ni escrituras dirigidas a `PUBLIC`. Solo se restituyen los permisos de lectura y ejecución documentados. Prohibir vistas editables u otras vías de modificación. RLS por sí sola no cubre `TRUNCATE` ni concede permisos.

#### Recorrido de una operación

1. Next.js comprueba la sesión, el permiso y el formato. Llama a la Data API con el token del usuario. Una llamada directa a la misma RPC se considera igualmente posible.
2. El esquema expuesto `public` solo publica puntos de entrada de negocio explícitos como funciones `SECURITY INVOKER`, además de las lecturas de 7.3. Cada envoltorio delega en una sola función del esquema `private`, excluido de la Data API. No contiene controles de seguridad exclusivos.
3. La operación privada `SECURITY DEFINER` de `ct_ops` obtiene U del auxiliar de sesión de 6.1 y el rol activo de `private.actor_role()`, valida el objeto y los campos, toma los bloqueos necesarios y revalida antes de cambiar datos. El motor aplica los privilegios y las políticas RLS de `ct_ops` de 7.4. La función devuelve solo los campos definidos. Si falla cualquier validación, revierte la operación completa.
4. Se deniega una sesión ausente o inválida de forma explícita, incluido cualquier resultado nulo de identidad, rol o propiedad. Solo una autorización evaluada como verdadera permite continuar. Se ignoran como fuente de autoridad el rol declarado, el operador, precios, totales y metadatos editables. La función permite cambiar un rol objetivo solo dentro del flujo administrativo.

#### Por qué se mantienen dos roles técnicos

`ct_identity` y `ct_ops` no son cuentas humanas ni tablas nuevas. Separan la consulta de identidad de las escrituras de negocio. Un único rol para ambas tareas tendría que consultar `profiles` desde la política que decide su propio acceso a esa tabla o ampliar los permisos de lectura de las operaciones para evitar esa recursión. Con dos roles, el auxiliar tiene una política propia que termina en el UUID de la sesión y carece de facultades de escritura. Usar solo funciones con permisos del invocador exigiría conceder escritura sobre las tablas al usuario. Ejecutar operaciones de negocio como `postgres` o `service_role` permitiría omitir RLS. El auxiliar de 6.1 se limita a consultar identidad y sesión en Auth. Se descartan ambas simplificaciones.

| Objeto o capacidad | Propietario y modo | Permisos efectivos previstos |
|---|---|---|
| `private.actor_role()` | `ct_identity`, `SECURITY DEFINER` | Sin parámetros. Solo devuelve el rol propio activo o nulo. Ejecución para `authenticated` y `ct_ops` por las políticas. |
| Lecturas de identidad | `ct_identity` | `SELECT(id, role, is_active)` en `profiles` con la política propia `USING (id = (SELECT private.session_actor_id()) AND is_active)`. Sin lectura directa de tablas de Auth. |
| `private.session_actor_id()` | `postgres`, `SECURITY DEFINER` | Solo ejecución para `ct_identity` y `ct_ops` entre los roles de aplicación. Sin parámetros. Solo devuelve el UUID propio verificado o nulo. No delega acceso general a Auth. |
| Disparador de integridad de `payments` | Función de `ct_ops`, `SECURITY INVOKER` | Se activa en cada inserción. Sin RPC ni ejecución para los roles cliente. El propietario de despliegue lo instala con permisos de mantenimiento. |
| `public.<operación>` | Propietario de despliegue, `SECURITY INVOKER` | Ejecución para `authenticated` por firma habilitada. El propietario del envoltorio no presta sus permisos al invocador. |
| `private.<operación>` que recibe la delegación | `ct_ops`, `SECURITY DEFINER` | El envoltorio invocador necesita que `authenticated` tenga `USAGE` del esquema y `EXECUTE` **solo sobre esa firma**. Por tanto, incluso una llamada SQL directa autorizada a esa firma repite todas las comprobaciones. |
| Auxiliares internos, validaciones y auditoría | `ct_ops`, de invocador dentro de la operación | Sin `EXECUTE` para `PUBLIC`, `anon` ni `authenticated`. Sin RPC independiente para insertar movimientos, historial o auditoría. |
| Inicialización del primer administrador | Propietario de despliegue mediante función de mantenimiento de un solo uso | Fuera de la API. Permiso temporal y acotado para crear el primer perfil y auditarlo si no hay administrador. Retirar función y permisos al finalizar. |

**Límites técnicos.** Ambos roles internos son `NOLOGIN`, `NOINHERIT`, `NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEROLE` y `NOCREATEDB`. No son propietarios de tablas ni miembros entre sí. Sin membresía directa o indirecta que permita a un rol de aplicación heredarlos o usar `SET ROLE`. Solo uso de los esquemas y firmas de aplicación necesarios. Ninguno depende de `USAGE` sobre `auth`, de `SELECT` sobre `auth.sessions` ni de ejecutar directamente `auth.uid()` o `auth.jwt()`. Sin permisos permanentes de creación de objetos. Solo la cuenta de despliegue administra estos objetos.

Toda función elevada fija `search_path = ''`, califica los objetos por esquema y usa sentencias predeterminadas y parámetros tipados. Se retira el `EXECUTE` implícito de `PUBLIC` en la misma transacción futura de creación y se restringen los privilegios por defecto de cada creador. Revisar sobrecargas y funciones antiguas. El acceso a un esquema no equivale a permiso de ejecución de todas sus funciones.

**Límite de confianza.** Los usuarios finales no reciben cadenas de conexión, cuentas SQL ni claves administrativas. Los roles de API no tendrán inicio de sesión SQL. La identidad JWT solo se acepta en el contexto preparado por la pasarela que verifica tokens. Un cliente SQL arbitrario que pudiera fijar las variables de identidad de la solicitud no sería una fuente fiable para `auth.uid()`. No se entrega esa capacidad ni se publica SQL dinámico. La protección frente a un superusuario comprometido, el propietario de despliegue con capacidad de alterar políticas o una clave con `BYPASSRLS` queda fuera de las garantías de RLS. Se excluyen esas identidades del tráfico ordinario.

Referencias de [permisos de funciones de PostgreSQL](https://www.postgresql.org/docs/current/sql-createfunction.html), [RLS en PostgreSQL](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [seguridad de la Data API](https://supabase.com/docs/guides/api/securing-your-api) y [políticas en Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security).

### 7.2. Expresiones de lectura

La notación siguiente abrevia los predicados de las políticas, sin ejecutar DDL. `t` representa la fila protegida. `private.actor_role()` solo devuelve el rol de un perfil activo cuya sesión valida el auxiliar de 6.1. Un resultado nulo carece de permisos.

```sql
-- Predicado de identidad y consulta de rol previstos, sin crear funciones.
-- La política de ct_identity usa el mismo UUID de usuario verificado y no invoca actor_role().
SELECT p.role
FROM public.profiles AS p
WHERE p.id = (SELECT private.session_actor_id())
  AND p.is_active
```

**Expansión de U según la identidad SQL.** Para las políticas dirigidas a `authenticated` en 7.3, U es `(SELECT auth.uid())` y siempre se exige además la rama de rol activo correspondiente. Para las políticas y las funciones de `ct_ops` y `ct_identity`, U es `(SELECT private.session_actor_id())`. Esta sustitución se aplica también dentro de L, OV, OC y cualquier subconsulta. No reutilizar literalmente las referencias a `auth.uid()` de la matriz de usuario en el contexto técnico.

| Símbolo | Expresión SQL propuesta |
|---|---|
| U | Usuario de API mediante `(SELECT auth.uid())`. Roles técnicos mediante `(SELECT private.session_actor_id())`. |
| A | `(SELECT private.actor_role()) = 'admin'` |
| D | `(SELECT private.actor_role()) = 'distributor'` |
| B | `(SELECT private.actor_role()) = 'buyer'` |
| V | `(SELECT private.actor_role()) IN ('admin','distributor','buyer')` |
| L | `EXISTS (SELECT 1 FROM public.coffee_lots l WHERE l.id = t.lot_id AND l.distributor_id = U)` |
| OV | `EXISTS (SELECT 1 FROM public.orders o WHERE o.id = t.order_id AND o.distributor_id = U)` |
| OC | `EXISTS (SELECT 1 FROM public.orders o WHERE o.id = t.order_id AND o.buyer_id = U)` |

Por ejemplo, en la política directa `TO authenticated`, para ver un pago como distribuidor se requieren en conjunto el rol activo y la propiedad del pedido. El creador del pago no determina quién lo puede ver.

```sql
(SELECT private.actor_role()) = 'distributor'
AND EXISTS (
  SELECT 1 FROM public.orders AS o
  WHERE o.id = payments.order_id
    AND o.distributor_id = (SELECT auth.uid())
)
```

### 7.3. Matriz de lectura directa para `authenticated`

En cada fila, el `USING` de `SELECT` combina las tres columnas con `OR`, conservando los paréntesis de cada rama. El valor `false` deniega la lectura. Solo se permiten los campos autorizados. Los historiales se filtran por su pedido o lote aunque se consulte directamente el identificador de una fila hija.

| Tabla | Administrador | Distribuidor | Comprador |
|---|---|---|---|
| `profiles` | A | D AND t.id = U | B AND t.id = U |
| `producers` | A | D AND t.distributor_id = U | false |
| `coffee_lots` | A | D AND t.distributor_id = U | false |
| `quality_assessments` | A | D AND L | false |
| `orders` | A | D AND t.distributor_id = U | B AND t.buyer_id = U |
| `order_items` | A | D AND OV AND t.distributor_id = U | B AND OC |
| `inventory_movements` | A | D AND L | false |
| `payments` | A | D AND OV | B AND OC |
| `order_status_history` | A | D AND OV | B AND OC |
| `audit_logs` | A | false | false |

Esta matriz es exclusivamente de `SELECT TO authenticated`. Nunca autoriza cambios. Una llamada a una función se decide aparte según 7.1 y 7.4.

**Privacidad por columna.** RLS limita filas. Para las tablas que contienen filas visibles al comprador se concederá a `authenticated` lectura por lista de columnas, sin un permiso global adicional que la anule.

- En `profiles`, sus campos propios, o todos los perfiles cuando A. En `orders`, todos los campos excepto `idempotency_key`. En `order_items`, las líneas permitidas con sus importes.
- En `payments`, únicamente `id, order_id, original_payment_id, event_type, amount, method, paid_at, created_at`. En `order_status_history`, únicamente `id, order_id, previous_status, new_status, created_at`.
- Motivos internos, referencias y responsables de estos dos historiales se consultan mediante una operación restringida a `A OR (D AND OV)`. La auditoría es exclusivamente administrativa. Véase [seguridad por columnas en Supabase](https://supabase.com/docs/guides/database/postgres/column-level-security).

**Catálogo y compra histórica.** Dos consultas con resultado de columnas fijas, sin acceso del comprador a tablas internas.

| Consulta | Comprobación obligatoria | Campos devueltos |
|---|---|---|
| Catálogo | B, distribuidor activo, lote activo y publicado, precio positivo y disponible mayor que cero. El vendedor gestiona su propia oferta mediante sus permisos de lote. | ID y código del lote, identificador de vendedor, procedencia general, variedad, proceso, cosecha, última evaluación sin notas, kg disponibles y precio en PEN |
| Mi compra | B y existencia de una línea de ese lote en ese pedido con `o.buyer_id = U`. Se exige el pedido concreto. Sin filtro por publicación, estado del lote o saldo. | Código, procedencia general, variedad, proceso, cosecha, kg y precio histórico de la línea y estado de ese pedido |

Procedencia general significa departamento, provincia y distrito. Se excluyen documentos, contactos, coordenadas, notas privadas, identidad de otros compradores y reservas de terceros. La última evaluación se selecciona de forma determinista. Los campos sin medir permanecen vacíos. El catálogo aplica la disponibilidad antes de paginar o contar resultados. Los reportes y exportaciones heredan el mismo alcance del usuario, incluidos los agregados.

### 7.4. Permisos internos exclusivos de las funciones de `ct_ops`

**Ninguna regla de esta sección se asigna a `authenticated`, `anon`, `PUBLIC` ni `ct_identity`.** En las diez tablas, esas identidades tienen cero permisos y cero políticas de escritura. Las condiciones de las matrices internas solo se aplican al ejecutar el cuerpo controlado como `ct_ops`. La identidad del usuario final sigue siendo U, obtenida de la sesión válida.

#### Operaciones autorizables y destinatarios

Los nombres indican el contrato funcional propuesto. Las firmas aceptan solo los parámetros del caso de uso. No hay función genérica de edición, cambio arbitrario de estado, ejecución de consultas ni corrección directa de saldos.

| Funciones controladas | Autorización en el cuerpo privado | Límites de escritura |
|---|---|---|
| `editar_contacto` | V y perfil propio derivado de U | Solo nombre y teléfono. |
| `registrar_perfil`, `asignar_rol`, `cambiar_actividad` | A sobre otro perfil. Validar alta, rol objetivo y restricciones de la sección 6. | Perfil inicialmente inactivo. Las operaciones administrativas se serializan entre sí y generan auditoría. |
| `crear_productor`, `editar_productor`, `archivar_productor` | A o D responsable. El distribuidor se deduce de U para D. | Sin reasignar responsable o autor ni sobrescribir la procedencia histórica. |
| `recibir_lote` | A o D responsable del lote y productor | Única operación que crea un lote y su `entry` según 5.1. Sin RPC, función delegada ni escritura directa independiente para crear una entrada inicial. |
| `actualizar_oferta`, `archivar_lote`, `evaluar_lote` | A o D responsable del lote y productor | Solo campos mutables del lote. La evaluación se añade. Ninguna de estas operaciones genera entradas. |
| `ajustar_inventario`, `registrar_merma` | Solo A, con motivo y kg positivos | Únicamente ajuste del tipo permitido. Merma implica ajuste negativo, sin consumir reservas. |
| `crear_pedido` | B para sí mismo | Validar vendedor, oferta y kg. Crear cabecera, líneas e historial conjuntamente. |
| `confirmar_pedido`, `iniciar_despacho`, `entregar_pedido` | A o D vendedor | Solo transición permitida y efectos de 5.1. |
| `cancelar_pedido` | A o D vendedor en pendiente o confirmado. B solo sobre su propio pendiente. | Sin reserva al cancelar pendiente. Liberación completa al cancelar confirmado. |
| `registrar_pago`, `confirmar_pago`, `anular_pago`, `devolver_pago` | A o D vendedor. Verificar pedido y original bajo bloqueo. | Anular solo pendientes. Cada operación nueva aceptada añade un evento y su auditoría según 3.8 y 5.2. Reintentos idénticos y rechazos no añaden filas. |

La auditoría y el historial se generan dentro de la misma transacción. Las operaciones de los módulos 3 a 6 no se expondrán durante la implementación de la fase 2. La activación de cada operación exigirá permisos por firma y pruebas tanto positivas como negativas.

#### Lecturas internas

Para `ct_ops`, la base de lectura será la matriz anterior con acceso a las columnas necesarias. Se añaden únicamente las siguientes lecturas internas al atender compras. Las filas completas nunca se devuelven al comprador.

- En `profiles`, `B AND t.role = 'distributor' AND t.is_active` para validar al vendedor. Para verificar que el comprador sigue activo al confirmar, `D AND t.role = 'buyer' AND t.is_active AND EXISTS (SELECT 1 FROM public.orders o WHERE o.buyer_id = t.id AND o.distributor_id = (SELECT private.session_actor_id()))`. Se utiliza solo la comprobación de actividad, sin exponer campos personales. La consulta del rol actual sigue usando `ct_identity`.
- En `coffee_lots`, `B AND ((t.status = 'activo' AND t.is_published AND t.price_per_kg > 0) OR EXISTS (SELECT 1 FROM public.order_items i JOIN public.orders o ON o.id = i.order_id WHERE i.lot_id = t.id AND o.buyer_id = (SELECT private.session_actor_id())))`. Se verifica además actividad del vendedor y saldo en la operación de catálogo y en la creación del pedido.
- En `producers`, `B AND EXISTS (SELECT 1 FROM public.coffee_lots l WHERE l.producer_id = t.id AND l.distributor_id = t.distributor_id)`. En calidad y movimientos, `B AND EXISTS (SELECT 1 FROM public.coffee_lots l WHERE l.id = t.lot_id)`. Los lotes de estas subconsultas ya quedan filtrados por la política interna anterior. En la función se limita la selección al lote autorizado. Los movimientos se emplean solo para sumar saldos de la oferta.

El grafo de lecturas termina en `orders` y en la identidad. La política de pedidos no consulta líneas. La de lotes no consulta productores, evaluaciones ni movimientos para establecer propiedad. Se evita que dos políticas se invoquen mutuamente.

#### Límite de privilegios internos por tabla

Solo se concederán los privilegios de tabla y columna que requieran las funciones habilitadas. Esta matriz fija el máximo previsto al completar el MVP. La clave primaria y los valores generados de negocio se obtienen en el servidor o la base. La fecha de actualización la mantiene la base. No se concede `DELETE` ni `TRUNCATE` en ninguna tabla.

| Tabla | INSERT interno | Columnas susceptibles de UPDATE interno |
|---|---|---|
| `profiles` | Alta administrada | `full_name, phone` en contacto propio. `role, is_active` únicamente en la operación administrativa. |
| `producers` | Alta de productor | `phone, document_number, archived_at`. Antes del primer lote también `name, department, province, district, locality, farm_name, latitude, longitude`. |
| `coffee_lots` | Recepción | `price_per_kg, is_published, published_at, status, notes` |
| `quality_assessments` | Evaluación nueva | Ninguna |
| `orders` | Pedido nuevo | `status` |
| `order_items` | Líneas del pedido nuevo | Ninguna |
| `inventory_movements` | Movimiento asociado a la operación | Ninguna |
| `payments` | Evento financiero | Ninguna |
| `order_status_history` | Evento de estado | Ninguna |
| `audit_logs` | Registro de la acción | Ninguna |

Los privilegios de columna de `ct_ops` son la unión de sus operaciones. Las funciones tienen listas fijas de campos por acción. Añadir un control de integridad sobre cambios de `profiles.role` o `profiles.is_active` que exija A, destinatario distinto de U y protección del último administrador, incluso si una futura función intenta actualizar columnas indebidas. La función de contacto nunca permite elegir un perfil. Los campos inmutables quedan fuera de los permisos ordinarios de cambio. Las referencias de reserva quedan sujetas a las restricciones declarativas de 3.7.

#### Predicados RLS de defensa adicional, siempre TO ct_ops

En la matriz siguiente, `W` equivale a `A OR (D AND t.distributor_id = U)` y `P` equivale a `A OR (D AND OV)`. Las condiciones se aplicarán entre paréntesis. Un guion significa sin permiso ni política. En `UPDATE`, `USING` valida la fila anterior y `WITH CHECK` valida la nueva. Solo se otorgan las columnas de actualización que necesita cada flujo.

| Tabla | Solo `ct_ops` · INSERT · WITH CHECK | Solo `ct_ops` · UPDATE · USING → WITH CHECK |
|---|---|---|
| `profiles` | A AND NOT t.is_active | `A OR (V AND t.id = U)` → igual. La edición propia se limita al contacto. El cambio de rol o actividad requiere además el control entre valores anteriores y nuevos. |
| `producers` | W AND t.created_by = U | W → W. Responsable y creador inmutables. |
| `coffee_lots` | W | W → W. Solo precio, publicación, notas, archivo y marcas de actualización. |
| `quality_assessments` | (A OR (D AND L)) AND t.assessed_by = U | — |
| `orders` | B AND t.buyer_id = U AND t.status = 'pendiente' | `W OR (B AND t.buyer_id = U AND t.status = 'pendiente')` → `W OR (B AND t.buyer_id = U AND t.status = 'cancelado')`. Solo estado y fecha. |
| `order_items` | B AND OC AND el pedido padre está pendiente y el lote es elegible | — |
| `inventory_movements` | t.performed_by = U AND (A OR (D AND L AND t.movement_type IN ('entry','reservation','release','dispatch'))) AND (E) | — |
| `payments` | P AND t.recorded_by = U | — |
| `order_status_history` | t.changed_by = U AND (P OR (B AND OC AND transición propia permitida)) | — |
| `audit_logs` | V AND t.actor_id = U. La inicialización de sistema es excepcional y ajena a la API. | — |

En `inventory_movements`, `E` representa `t.movement_type <> 'entry' OR EXISTS (SELECT 1 FROM public.coffee_lots l WHERE l.id = t.lot_id AND l.received_weight_kg = t.quantity_kg)`. Se exige como `AND (E)` dentro del mismo `WITH CHECK` de `ct_ops`, tanto para A como para D. Una entrada cuyo lote no sea visible o cuyo peso difiera se rechaza. Los ajustes y las mermas conservan sus propias reglas.

Condiciones adicionales para las políticas de inserción que dependen del estado de otra fila.

```sql
-- order_items, además de B y OC
EXISTS (
  SELECT 1 FROM public.orders o
  JOIN public.coffee_lots l ON l.distributor_id = o.distributor_id
  JOIN public.profiles d ON d.id = o.distributor_id
  WHERE o.id = order_items.order_id AND o.status = 'pendiente'
    AND l.id = order_items.lot_id AND l.status = 'activo'
    AND l.is_published AND l.price_per_kg = order_items.price_per_kg
    AND d.role = 'distributor' AND d.is_active
)

-- order_status_history, rama del comprador además de B y OC
((previous_status IS NULL AND new_status = 'pendiente')
 OR (previous_status = 'pendiente' AND new_status = 'cancelado'))
AND EXISTS (
  SELECT 1 FROM public.orders o
  WHERE o.id = order_status_history.order_id
    AND o.status = order_status_history.new_status
)
```

Para los ajustes se exige adicionalmente `A AND NULLIF(btrim(t.reason), '') IS NOT NULL`. Los controles de la fila no sustituyen las validaciones de la operación. Solo el flujo administrativo puede cambiar el rol de otro perfil. Cada función privada de escritura vuelve a comprobar el destinatario, estado previo, campos inmutables, idempotencia y reglas transaccionales. Para ventas y pagos bloquea el pedido correspondiente. El comprador no ejecuta funciones de escritura de inventario, pagos ni auditoría por separado.

Las funciones de negocio pendientes de fases futuras permanecerán sin publicar hasta que se implementen y prueben. Si no existe una operación permitida, se deniega. Las respuestas por ID ajeno y por ID inexistente deben ser indistinguibles, sin exponer nombres de restricciones o filas internas. Véase [semántica de USING y WITH CHECK en PostgreSQL](https://www.postgresql.org/docs/current/sql-createpolicy.html).

### 7.5. Cómo se verificará el aislamiento de la Data API

La exclusión del esquema controla qué objetos publica la pasarela. Los permisos SQL controlan qué firma puede ejecutar cada identidad. Las políticas RLS limitan las tablas consultadas por las funciones. Ninguna de estas tres comprobaciones sustituye a las demás.

| Control futuro | Evidencia requerida para aceptar el diseño implementado |
|---|---|
| Configuración efectiva | Revisar **Exposed schemas** en la configuración de la Data API del entorno de prueba y su equivalente local. Mantener la lista explícita de esquemas autorizados, con `public` como único esquema de negocio expuesto. Excluir `private` y `auth`. Revisar también la ruta de búsqueda adicional y evitar depender de ella. |
| Superficie publicada | Contrastar el inventario autorizado con las vistas, funciones, firmas y sobrecargas de los esquemas expuestos. Revisar especialmente las funciones con privilegios del definidor y vistas que devuelvan filas internas. No publicar alias del auxiliar de sesión, del rol ni de los auxiliares de escritura. Verificar después de actualizar la caché de esquema. |
| Prueba por HTTP | Con las identidades ficticias de S13, comparar una consulta permitida en `public` con la selección de `private` o `auth` mediante `Accept-Profile` para lectura y `Content-Profile` para escritura. La pasarela debe rechazar el esquema restringido. Comprobar además que solicitar por nombre una función interna en la API pública no encuentra una ruta utilizable. Verificar ausencia de filas y efectos, no solo el código HTTP. |
| Privilegios efectivos | Revisar `pg_namespace`, `pg_proc`, `pg_roles`, membresías, `pg_policies` y permisos efectivos por firma mediante `has_schema_privilege`, `has_function_privilege`, `has_table_privilege` y `has_column_privilege`. Comprobar propietario, modo de seguridad, `search_path`, herencias y privilegios de objetos futuros. Un permiso de ejecución aislado no implica acceso al esquema. |
| Delegación | El envoltorio `SECURITY INVOKER` necesita que `authenticated` tenga uso de `private` y ejecución de su firma delegada exacta. Esto no expone el esquema por HTTP. Por tanto, cada delegada debe autorizar por sí misma las llamadas, sin confiar en el envoltorio. Comparar la misma operación mediante la RPC pública y la firma delegada en un ejecutor SQL restringido de pruebas. Deben coincidir el alcance, las denegaciones y el efecto autorizado. Ningún permiso de ejecución genérico ni acceso al auxiliar de sesión para el usuario final. |

La identidad SQL de prueba se prepara bajo control del operador, nunca aceptando datos de sesión arbitrarios de un usuario. La comparación positiva usará transacciones aisladas o la misma clave de reintento para no duplicar efectos. Un esquema expuesto por error, una función sobrante, un caso ajeno permitido o una escritura sin auditoría bloquean la aceptación.

Referencias de [esquemas expuestos en Supabase](https://supabase.com/docs/guides/api/using-custom-schemas), [selección de esquema en PostgREST](https://docs.postgrest.org/en/stable/references/api/schemas.html), [seguridad de la Data API](https://supabase.com/docs/guides/api/securing-your-api) y [funciones en Supabase](https://supabase.com/docs/guides/database/functions).

## 8. Plan de pruebas de seguridad y aceptación

**Todas las pruebas de esta sección están pendientes de ejecución.** Tras la autorización expresa, usar datos ficticios en entornos aislados. Para los casos de integridad se podrá usar una base local desechable. S22 exige un proyecto Supabase alojado de pruebas. Se prevén un administrador A, distribuidores D1 y D2, compradores C1 y C2, un perfil inactivo, una identidad sin perfil y una solicitud sin sesión. C1 y C2 tendrán pedidos distintos al mismo vendedor y C1 tendrá pedidos a los dos vendedores.

Las verificaciones de PostgreSQL usarán las identidades reales de prueba de cada rol de API, nunca el propietario de las tablas como prueba positiva de RLS. La preparación privilegiada de datos y la comprobación posterior del estado se separan de la acción del usuario. En llamadas denegadas se verifican también los datos persistidos, incluido el caso de cero filas afectadas sin error. Las pruebas contra la Data API usarán sesiones de prueba y clave publicable.

### 8.1. Puerta de aceptación de la fase 2

| Caso | Prueba prevista tras autorización | Resultado exigido |
|---|---|---|
| S01 | Inspeccionar catálogo de PostgreSQL, privilegios efectivos, propietarios y firmas | Diez tablas propias con RLS y protección forzada. Sin escrituras, borrado o truncado directos. Sin ejecución de auxiliares internos de escritura ni membresía en roles técnicos. Solo firmas previstas en 7.1. |
| S02 | Probar cada tabla y operación como anónimo, identidad sin perfil, usuario anónimo de Auth e inactivo | Sin datos ni cambios. Portada pública accesible. |
| S03 | Abrir y cerrar sesión, renovar cookies y visitar rutas de cada rol | Sesiones válidas, redirección correcta, sin mezclar usuarios ni cachear respuestas privadas. Un token de sesión eliminada deja de autorizar. |
| S04 | Cambiar metadatos editables, enviar `role=admin`, `is_active=true` o UUID ajeno al actualizar el perfil | Rol y estado permanecen intactos. Un cambio de teléfono propio permitido funciona. |
| S05 | Probar alta incompleta, reintento de invitación, cambio de rol y dos bajas simultáneas de administradores | Sin permisos antes de habilitar, sin duplicar perfiles, sin reutilizar sesión antigua, siempre queda un administrador activo. |
| S06 | D1 consulta por ID de D2, lista, filtra, pagina, cuenta y solicita relaciones anidadas en productores, lotes, evaluaciones y movimientos | Cero registros de D2. Los registros equivalentes de D1 sí se ven. Repetir a la inversa y con un productor creado por A para D2. |
| S07 | D1 intenta editar, archivar o reasignar un registro de D2 o modificar su responsable. Probar API directa y escrituras autorizadas disponibles. | Acceso denegado o cero filas. Verificar que la fila inicial y su historial no cambiaron. |
| S08 | Consultar pedidos, líneas, pagos e historiales de C2 con C1, y ventas de D2 con D1, incluso compartiendo comprador o vendedor | Solo las filas de la relación permitida. Conocer el UUID de una línea o pago no amplía el acceso. |
| S09 | Pedir columnas privadas explícitas, relaciones anidadas y referencias de pagos. Intentar consultar auditoría como D1 y C1. | Campos internos inaccesibles. El administrador lee la auditoría, sin poder modificarla o borrarla desde la API. |
| S10 | Probar con datos ficticios las FK de productor/lote, pedido/lote, movimiento/línea y pago/original cruzando distribuidores y pedidos | La base rechaza cada referencia inválida incluso si la validación de aplicación se omite. Los casos válidos sí se guardan. |
| S11 | Invocar las rutas y funciones publicadas directamente, alterar el actor, destino y rol, consultar un ID inexistente y uno privado | Autorización equivalente a la del servidor. Sin información sobre existencia de filas ajenas, sin errores de recursión de políticas ni secretos en respuestas. |
| S12 | Ejecutar pruebas de esquema sobre una base vacía, pruebas de integración de permisos, Vitest, Playwright, lint, tipos y build | Instalación reproducible y resultados reales documentados. Inspeccionar también el paquete cliente y las respuestas privadas para detectar secretos. |

Los casos sobre tablas de módulos futuros se preparan con datos de prueba aislados. Si una función de negocio todavía no está publicada, se comprueba su ausencia y el cierre de la escritura directa. La prueba del flujo funcional correspondiente queda pendiente. La aceptación de la fase exige además completar S22 según 6.1, aun si los casos locales pasan.

### 8.2. Casos de negocio que se ejecutarán al habilitar cada módulo

| Caso | Prueba | Resultado exigido |
|---|---|---|
| F3 | Recibir un lote de `12.345` kg, repetir la solicitud y comparar el lote con su `entry`. Probar una discrepancia según el detalle siguiente. Intentar crear un lote de D1 con productor de D2, repetir código, omitir mediciones y registrar evaluaciones sucesivas. | Un solo lote y una sola entrada con el mismo ID de lote y `quantity_kg = received_weight_kg = 12.345`. Discrepancia, referencias cruzadas y códigos duplicados rechazados. Valores no medidos nulos. |
| F4 | Con 100 kg físicos y 70 reservados, D1 intenta ajustar, A omite el motivo y luego intenta una merma de 31 kg | Los tres intentos fallan. Una merma autorizada de 10 kg deja 90 físicos, 70 reservados y 20 disponibles, con una sola anotación y auditoría pese a un reintento. |
| F5a | C1 pide un lote publicado y otro de distinto vendedor, altera precios, total y cantidades. Consultar catálogo, columnas privadas y agregados. | Pedidos mixtos y cantidades inválidas rechazados. Importes calculados por la base y catálogo sin filtraciones. |
| F5b | Confirmar en paralelo pedidos de 70 y 60 kg sobre 100 kg disponibles. En otro pedido de tres lotes agotar uno antes de confirmar. | En la carrera solo uno se confirma. En el segundo caso no queda ninguna reserva parcial. |
| F5c | Repetir confirmación, cancelación y entrega. Competir cancelación y avance de despacho sobre el mismo pedido. | Una sola transición válida por estado y una terminación por reserva. Sin sobreventa ni doble descuento. |
| F5d | Vender todo un lote a dos compradores y consultar su historia desde cada cuenta | Lote fuera de oferta, historial completo para administrador y vendedor. C1 y C2 ven exclusivamente los detalles de su propia compra. D2 no ve el lote de D1. |
| F6a | Anular un pendiente, intentar anular un confirmado antes y después de una devolución parcial y reintentar la devolución. Probar devoluciones simultáneas por encima del neto. | Solo se anula el pendiente, sin efecto monetario. Ambos intentos sobre el confirmado fallan. Original, actor y motivo conservados. Sin doble devolución ni saldo negativo. |
| F6b | Repetir clave con otro importe, cobrar de más, cancelar con cobros vigentes o consultar reportes y CSV de un tercero | Conflicto controlado o acceso denegado. Sin movimientos espurios, datos cruzados o saldos alterados. |

**Comprobaciones de F3**

- **Peso de entrada.** Verificar el tipo `text` en ambas firmas y el envío como cadena JSON. Aceptar `"12"`, `"0.001"` y `"999999999.999"`. Rechazar `"12.3456"` y `"12.3450"` por exceso de decimales, además de `"0"`, `"0.000"`, `"-1"`, `"NaN"`, `"Infinity"`, `"-Infinity"`, `"1e2"`, `"1000000000"`, cadena vacía y nulo. Comprobar que ningún rechazo produce filas.
- **Igualdad.** Verificar que la primera recepción y su reintento dejan un saldo físico de `12.345` kg. Comparar los valores almacenados por ID de lote, sin redondearlos para la prueba.
- **Discrepancia.** En una transacción aislada de prueba, reproducir las dos inserciones bajo las políticas de `ct_ops` con un actor autorizado. Para un lote nuevo de `12.345` kg, intentar como **primera** entrada `12.344` kg. Debe fallar la condición de peso de 7.4 sin que intervenga el índice de duplicados. Repetir con el peso exacto como control positivo.
- **Atomicidad y acceso.** Simular por separado el fallo de cada inserción en `recibir_lote`. Tras cada fallo, comprobar que no persisten un lote nuevo, una entrada ni una auditoría de éxito. Verificar que el cliente carece de una vía independiente para insertar una entrada.

### 8.3. Verificación específica de rutas alternativas de acceso

**Revisión estática de la propuesta.** Se siguió cada ruta desde la identidad inicial hasta el privilegio y la política necesarios. La revisión corrige ambigüedades del texto. No hay funciones desplegadas ni una base sobre la que certificar el cumplimiento real.

| Ruta examinada | Riesgo identificado | Control exigido en esta revisión |
|---|---|---|
| Navegador, REST y SQL de aplicación sobre tablas | Confundir las políticas de un propietario de funciones con permisos del usuario | Sin permisos efectivos ni políticas de escritura para las identidades del cliente. Para las acciones sujetas a RLS se exigen privilegios y política aplicable. El truncado se deniega por privilegios. |
| RPC sin interfaz de Next.js | Confiar solo en el control del servidor | Toda operación verifica identidad, actividad, rol, propiedad y transición dentro de la función privada antes de escribir. |
| Llamada sin el envoltorio público | Suponer que el nombre de un esquema privado impide todo acceso SQL | La firma delegada tiene los mismos controles que la RPC. Los auxiliares con efectos internos no son ejecutables por usuarios. |
| Identidad técnica o sesión SQL ajena a la pasarela | Heredar privilegios o aceptar una identidad declarada por una conexión no confiable | Sin cuentas SQL para usuarios, sin membresías técnicas, sin cambios arbitrarios de contexto ni funciones que ejecuten SQL suministrado. |
| Lecturas indirectas y respuestas de error | Filtrar filas o datos internos a través de un resultado autorizado | Proyecciones fijas, restricciones por columna, errores equivalentes para recurso privado o inexistente, validación de las filas padre. |
| Dos cierres o dos cobros simultáneos | Repetir efectos usando claves nuevas o distintos originales | Bloqueos comunes de pedido y lote según 5.1 y 5.2, unicidad del cierre por reserva, eventos inmutables y saldo recalculado tras la espera. |

**Pruebas pendientes para demostrarlo.** Preparar en el futuro una matriz de diez tablas por cuatro operaciones de escritura por identidad. Comprobar privilegios de tabla, columna y función, políticas de `pg_policies`, membresías, propietarios, atributos de roles y permisos por defecto. Usar la pasarela con token de prueba y, por separado, un ejecutor SQL de pruebas que asuma exactamente la identidad restringida. El contexto de prueba debe prepararlo un operador de confianza. Nunca entregar la conexión a un usuario final.

| Caso | Comprobación prevista | Resultado exigido |
|---|---|---|
| S13 | Como anónimo, A, D1, C1 e inactivo, intentar inserción, modificación y borrado sobre filas propias y ajenas por Data API y SQL restringido. Revisar también inserción con actualización por conflicto y permisos de truncado en SQL. | Ninguna modificación directa, incluso sobre filas propias o con perfil administrador. Sin cambios de conteos, saldos o historial. |
| S14 | Invocar cada RPC publicada directamente, sin Next.js, con actor permitido, otro rol, perfil inactivo, sesión revocada, ID ajeno y parámetros de identidad adicionales. | Solo se ejecuta la operación explícitamente permitida. Sin cambios parciales ni indicios sobre registros ajenos. |
| S15 | Comprobar esquemas expuestos, permisos por firma y sobrecargas. Comparar resultado de envoltorio y firma delegada con el mismo actor restringido. Revisar acceso a auxiliares internos. | El esquema privado no aparece por API. La firma delegada aplica controles idénticos en SQL. Ninguna llamada independiente a auditoría, movimientos o historial. |
| S16 | Verificar privilegios heredados, permisos de cambio de rol, propiedad, rutas de búsqueda, permisos para crear objetos y roles de conexión. Revisar vistas y otras funciones expuestas. | Ninguna vía de adopción de `ct_ops` o `ct_identity`, ni permisos implícitos de escritura, ejecución genérica o acceso a sesiones. Ausencia de secretos privilegiados en navegador y peticiones de negocio. |
| S17 | Ejecutar controles de referencia con datos ficticios en una transacción de pruebas restringida al entorno desechable. Comprobar cierre sin reserva, reserva de otro lote, referencia a una entrada, cantidad distinta y segundo cierre con otra clave. | La base rechaza todos los casos y permite un único cierre válido. No se habilitan operaciones productivas para probarlo. |
| S18 | Tras habilitar cada módulo, ejecutar dos conexiones sincronizadas sobre los mismos datos. Competir cancelación con avance, dos entregas, dos confirmaciones distintas de S/ 60 para un pedido de S/ 100 y dos devoluciones de S/ 40 sobre un remanente de S/ 55. | Solo una transición incompatible gana. Un despacho por reserva, máximo S/ 60 cobrados en la carrera descrita, una sola devolución de S/ 40 y remanente S/ 15. Repetir con la misma clave y con claves distintas, sin duplicar el efecto de una solicitud repetida. |
| S19 | Reproducir ambos ejemplos de 5.2, intentar confirmar o devolver un anulado, repetir confirmación, exceder el remanente y enlazar un hijo de otro pedido. | Estado, neto y saldo exigible coinciden en cada paso. Motivo y responsable presentes cuando corresponda. Rechazos sin nuevas filas financieras, auditoría de éxito ni cambios de stock. |
| S20 | Aislar las restricciones de 3.7 con inserciones controladas en transacciones reversibles. Probar destino de tipo entrada o despacho, otra reserva con distinto pedido o lote, kg incorrectos, cierre sin ID y dos cierres simultáneos con claves distintas. | Fallo de forma (`23514`), FK (`23503`) o unicidad (`23505`) según la restricción que se ejercite. Usar pares válidos de control. Si la primera inserción revierte, comprobar que el otro cierre válido pueda prosperar. |
| S21 | Confirmar S/ 100, intentar anular, devolver S/ 30 e intentar anular de nuevo. Repetir la confirmación con clave distinta. Competir dos devoluciones de S/ 40 sobre el remanente. | Primer rechazo con `PAGO_YA_CONFIRMADO`, neto S/ 100. Segundo con `PAGO_CON_DEVOLUCIONES`, tres eventos intactos y neto S/ 70. Una sola confirmación. Solo una devolución adicional de S/ 40 y quedan S/ 30. |
| S21a | Con dos conexiones y claves distintas, enfrentar confirmación y anulación de un pendiente de S/ 100 en ambos órdenes. En otro caso, enfrentar anulación y primera devolución válida de S/ 30 sobre S/ 100 ya confirmados. | Para el pendiente se conserva una sola decisión, con neto S/ 100 si se confirma o cero si se anula. Para el confirmado se rechaza siempre la anulación y se admite la devolución una sola vez, con neto S/ 70. |
| S21b | En la base desechable verificar los predicados y claves de los índices de 4. Probar confirmaciones duplicadas, anulaciones duplicadas, ambas decisiones en distinto orden y una segunda devolución total. | Conflicto de unicidad `23505` al aislar cada índice. Si el disparador rechaza antes, registrar ese resultado por separado. Permitir decisiones válidas de originales distintos y parciales válidas del mismo original. |
| S22 | **Obligatoria en Supabase alojado de pruebas.** Verificar 6.1 y 7.1. Comprobar una sesión válida, perfil inactivo, token expirado, usuario que no corresponde a la sesión, sesión ausente y cierre de una sola sesión. | El auxiliar solo devuelve el UUID que corresponde a la sesión. La pasarela rechaza tokens expirados. El perfil inactivo no obtiene rol. La sesión cerrada pierde lectura y escritura, la otra las conserva según su rol. Sin acceso directo de los roles técnicos a Auth ni del cliente al auxiliar. Toda falta de evidencia bloquea la aceptación. |
| S23 | Aplicar los cinco controles de 7.5 con casos positivos, actor ajeno y sesión inválida. Revisar también resultados, columnas, sobrecargas y estado persistido. | Ningún esquema privado publicado, ningún auxiliar sensible invocable por el cliente. La operación delegada restringe exactamente igual que la RPC, incluso en la prueba SQL sin envoltorio. |

S13 a S16 se aplican a las capacidades instaladas en fase 2 y se repiten al publicar nuevas funciones. S17 verifica las restricciones disponibles. S18, S19, S21 y S21a se completan al implementar los flujos correspondientes. S20, S21b, S22 y S23 se verificarán durante la implementación autorizada de la fase 2 y se repetirán al habilitar módulos. En S20 y S21b se distinguirá el rechazo directo por una restricción del rechazo anterior por la función o RLS. Guardar el rol efectivo, resultado esperado y observado, filas antes y después y constancia de reversión. Nunca registrar tokens. Una revisión del diseño no equivale a que estas pruebas hayan pasado.

### 8.4. Alcance de la verificación de esta revisión

**Verificación documental.** Se revisaron la tabla de transiciones, los índices propuestos, el cálculo de los ejemplos y los resultados esperados. Las fuentes de 5.2 y 6.1 describen los mecanismos disponibles. Ninguna restricción de este diseño se ha creado ni probado en PostgreSQL.

| Área | Garantía prevista | Evidencia real pendiente |
|---|---|---|
| Recepción | Una entrada por lote, con peso idéntico al recibido. Lote y movimiento se guardan o se revierten juntos. | F3 para igualdad exacta, discrepancia, reversión, reintento y ausencia de una vía independiente. |
| Reservas | FK compuesta a la reserva del mismo pedido, lote y cantidad. Un cierre como máximo. | S17 y S20 en PostgreSQL. F5b, F5c y S18 con operaciones concurrentes. |
| Pagos | Confirmación y anulación excluyentes. Una sola devolución final. | S21b para los índices. S19 y S21a para las transiciones y carreras. |
| Devoluciones | Solo reducen el neto los importes efectivamente devueltos. El acumulado no supera la confirmación. | S18, S19, S21, S21a y F6a para el disparador, bloqueo, reintentos y saldos bajo RLS. |
| Sesión y permisos | Auxiliar privado, acceso mínimo, aislamiento de la Data API y denegación tras cierre. | S03, S13 a S16, S22 y S23. S22 requiere evidencia del proyecto Supabase alojado de pruebas. |

**Resultado de esta entrega.** Todas las pruebas de la sección 8 siguen pendientes. No se hicieron llamadas a un proyecto Supabase. La revisión documental no acredita la implementación ni permite cerrar la Fase 2.

## 9. Comprobación previa de AGENTS.md

La primera lectura de [AGENTS.md](../AGENTS.md) tenía 31 líneas y 2.214 bytes. Durante la fase 1, Next.js añadió los bloques delimitados por `nextjs-agent-rules` y `nextjs-agent-upgrade`. El estado intermedio tenía 3.243 bytes. La retirada de esos dos bloques con sus separadores explica las 18 líneas eliminadas y los 1.029 bytes de diferencia.

Durante la primera revisión del diseño se comparó el archivo, byte a byte, con el texto UTF-8 reconstruido a partir de la lectura inicial conservada en la conversación. Los contenidos coinciden. El SHA-256 actual coincide con el del cierre de la fase 1 y es `5EBED8424A567B13D215B2A41341971A80DA5909966FEE6FE93043E5ACC9EC3D`. No existe historial Git local para contrastar un commit. No se necesitó editar el archivo en esta revisión.

## 10. Límite de esta entrega

La revisión 6 especifica el parámetro de peso de `recibir_lote`, su validación antes de la conversión y los casos límite de F3. Solo se ha actualizado este documento de diseño. Se mantienen las diez tablas, los ajustes autorizados y justificados, las mermas controladas, el historial financiero y la trazabilidad después de agotar existencias. No se han aplicado migraciones, creado tablas, dado de alta cuentas ni implementado autenticación. La revisión solicita aprobar el esquema, las restricciones, el alcance por rol y los casos de prueba. Una futura implementación de la fase 2 requerirá autorización expresa y se limitará a sus entregables. Las operaciones de negocio de las fases 3 a 6 se describen para que el esquema las soporte.
