# CaféTrack — Diseño inicial de base de datos

Este documento es una propuesta inicial para revisar antes de ejecutar migraciones. La base recomendada contiene **10 tablas**. Mantener el esquema sencillo, pero conservar calidad, movimientos y trazabilidad.

## Convenciones
- PostgreSQL en Supabase.
- UUID como identificador principal.
- Fechas en `timestamptz`; fechas de cosecha pueden ser `date`.
- Dinero y pesos en `numeric`, nunca `float`.
- `created_at` y, cuando corresponda, `updated_at`.
- Definir claves foráneas, índices, restricciones y políticas RLS en migraciones versionadas.

## Tablas propuestas

### 1. `profiles`
Perfil vinculado a `auth.users`.
- `id uuid` PK y FK a `auth.users.id`
- `full_name text`
- `email text`
- `phone text`
- `role text` restringido a `admin`, `distributor`, `buyer`
- `is_active boolean`
- `created_at`, `updated_at`

El usuario no puede cambiar su propio rol. El alta/cambio de rol debe hacerse mediante flujo seguro administrativo.

### 2. `producers`
- `id uuid` PK
- `name text`
- `document_number text null`
- `phone text null`
- `department text`, `province text`, `district text`, `locality text`
- `farm_name text null`
- `latitude numeric null`, `longitude numeric null`
- `created_by uuid` FK a `profiles.id`
- `created_at`, `updated_at`

### 3. `coffee_lots`
- `id uuid` PK
- `code text` UNIQUE
- `producer_id uuid` FK a `producers.id`
- `distributor_id uuid` FK a `profiles.id`
- `variety text`
- `harvest_date date null`
- `received_at timestamptz`
- `process_type text` restringido a `washed`, `natural`, `honey` (o etiquetas en español documentadas)
- `received_weight_kg numeric(12,3)` CHECK > 0
- `status text` para estado operativo del lote
- `notes text null`
- `created_at`, `updated_at`

No almacenar un saldo editable libremente en la interfaz. Si se decide mantener una columna de saldo como proyección para rendimiento, debe actualizarse exclusivamente dentro de las mismas transacciones que registran movimientos y tener mecanismos de reconciliación.

### 4. `quality_assessments`
Un lote puede tener varias evaluaciones a lo largo del tiempo.
- `id uuid` PK
- `lot_id uuid` FK a `coffee_lots.id`
- `assessed_by uuid` FK a `profiles.id`
- `assessed_at timestamptz`
- `moisture_percent numeric(5,2) null` CHECK entre 0 y 100
- `defect_percent numeric(5,2) null` CHECK entre 0 y 100
- `cupping_score numeric(5,2) null`
- `classification text null`
- `observations text null`
- `created_at`

Los campos medibles pueden ser NULL. No asignar valores predeterminados que aparenten una evaluación.

### 5. `orders`
- `id uuid` PK
- `buyer_id uuid` FK a `profiles.id`
- `distributor_id uuid` FK a `profiles.id`
- `status text` con transiciones controladas
- `currency text` por defecto `PEN`
- `total_amount numeric(14,2)` calculado en servidor/DB
- `idempotency_key text` o mecanismo equivalente para evitar pedidos duplicados
- `created_at`, `updated_at`

### 6. `order_items`
- `id uuid` PK
- `order_id uuid` FK a `orders.id`
- `lot_id uuid` FK a `coffee_lots.id`
- `quantity_kg numeric(12,3)` CHECK > 0
- `price_per_kg numeric(14,2)` CHECK >= 0
- `subtotal numeric(14,2)` calculado en servidor/DB
- `created_at`

Definir si un pedido puede tener lotes de más de un distribuidor. Para el MVP se recomienda que un pedido pertenezca a un solo distribuidor; validar que todos los lotes correspondan a ese distribuidor.

### 7. `inventory_movements`
Libro de movimientos de inventario.
- `id uuid` PK
- `lot_id uuid` FK a `coffee_lots.id`
- `movement_type text`: `entry`, `reservation`, `release`, `dispatch`, `adjustment`
- `quantity_kg numeric(12,3)` CHECK > 0
- `order_id uuid` FK a `orders.id` null
- `performed_by uuid` FK a `profiles.id`
- `reason text null`
- `idempotency_key text null`
- `created_at timestamptz`

Definir una convención inequívoca para calcular saldo disponible, reservado y vendido. No mezclar signos ambiguos: guardar cantidad positiva y representar el efecto según `movement_type`. La entrada inicial se registra al crear/recibir el lote. Una reserva aumenta reservado y reduce disponible; liberación hace lo contrario; despacho reduce reservado y aumenta vendido; ajuste debe tener motivo y validación administrativa.

### 8. `payments`
- `id uuid` PK
- `order_id uuid` FK a `orders.id`
- `amount numeric(14,2)` CHECK > 0
- `method text` (por ejemplo efectivo, transferencia u otro)
- `status text` (pendiente, confirmado, anulado)
- `paid_at timestamptz null`
- `recorded_by uuid` FK a `profiles.id`
- `reference text null`
- `created_at`

El MVP solo registra pagos y su confirmación; no mueve dinero ni se conecta a bancos.

### 9. `order_status_history`
- `id uuid` PK
- `order_id uuid` FK a `orders.id`
- `previous_status text null`
- `new_status text`
- `changed_by uuid` FK a `profiles.id`
- `note text null`
- `created_at`

### 10. `audit_logs`
- `id uuid` PK
- `actor_id uuid` FK a `profiles.id` null
- `action text`
- `entity_type text`
- `entity_id uuid null`
- `metadata jsonb` sin secretos ni datos innecesarios
- `created_at`

## Relaciones principales
- `profiles` 1:N `coffee_lots` como distribuidor.
- `producers` 1:N `coffee_lots`.
- `coffee_lots` 1:N `quality_assessments`.
- `profiles` 1:N `orders` como comprador y como distribuidor.
- `orders` 1:N `order_items`.
- `coffee_lots` 1:N `order_items`.
- `coffee_lots` 1:N `inventory_movements`.
- `orders` 1:N `payments`, `order_status_history` e `inventory_movements`.

## Reglas transaccionales que deben diseñarse
Implementar operaciones críticas mediante funciones SQL/RPC o transacciones de servidor correctamente protegidas:
1. Crear pedido: validar comprador, distribuidor, lotes activos, precios vigentes y cantidades; calcular importes en servidor.
2. Confirmar pedido: bloquear filas necesarias para evitar carreras; comprobar disponible; crear reservas y cambiar estado en una sola transacción.
3. Cancelar pedido confirmado: liberar reservas y cambiar estado en una sola transacción.
4. Entregar pedido: convertir reservas en despachos una sola vez; cambiar estado en la misma transacción.
5. Reintentos: usar claves idempotentes/restricciones únicas para evitar aplicar dos veces una operación.
6. Ajustar inventario: solo roles autorizados, motivo obligatorio y registro de auditoría.

## Seguridad/RLS
- Habilitar RLS en las 10 tablas.
- `admin`: acceso general autorizado.
- `distributor`: acceso a productores/lotes/evaluaciones/movimientos/pedidos vinculados a su identidad.
- `buyer`: lectura del catálogo publicado y acceso únicamente a sus pedidos, líneas y pagos.
- Evitar políticas basadas en valores de rol que el propio usuario pueda modificar.
- Las escrituras sensibles deben pasar por funciones/servidor que comprueben el actor y el rol.
- `audit_logs` debe ser de solo inserción para los flujos autorizados; impedir que usuarios ordinarios alteren o borren el historial.

Codex debe revisar estas políticas y proponer las expresiones SQL concretas antes de aplicarlas. No asumir que una política genérica cubre todas las relaciones indirectas.
