# CaféTrack · Fase 3 · Productores, lotes y calidad

**14 de diciembre de 2026 · 3.A (base de datos) probada en un clúster PostgreSQL desechable · 3.B (lecturas y acciones) y 3.C (pantallas) implementadas y probadas con Supabase simulado · Sin ejecutar contra Supabase alojado (S22 sigue bloqueada)**

Este documento complementa la [Revisión 6 del diseño de la fase 2](fase-2-diseno.md), que no se edita. Fija el contrato de las cinco operaciones que la fase 3 publica y las diferencias respecto de lo aprobado. Las migraciones aplicadas no se modifican: el cambio es la migración [20261214000600_fase3_productores_lotes_calidad.sql](../supabase/migrations/20261214000600_fase3_productores_lotes_calidad.sql).

## 1. Alcance

| Incluido | Diferido |
|---|---|
| `crear_productor`, `editar_productor`, `archivar_productor` | `actualizar_oferta` y `archivar_lote` (fases 4 y 5: dependen de saldos y catálogo) |
| `recibir_lote`, que crea el lote **y su entrada inicial** (3.3 y 5.1 del diseño) | Precio, publicación y catálogo |
| `evaluar_lote` | Ajustes, mermas, reservas y pedidos (fases 4 y 5) |
| Lectura directa bajo RLS (sin RPC) de productores, lotes, evaluaciones y movimientos | Vista del comprador («catálogo» y «mi compra»), fase 5 |

`recibir_lote` ya registra la entrada inicial. El elemento «Registrar entrada inicial» de la fase 4 queda cubierto aquí; la fase 4 consume los saldos.

## 2. Diferencias respecto de la Revisión 6

1. **Claves de reintento.** `producers` y `quality_assessments` reciben `idempotency_key uuid` (nullable) con índices únicos parciales `producer_request (created_by, idempotency_key)` y `assessment_request (assessed_by, idempotency_key)`. Siguen siendo diez tablas. Los lotes se reintentan con la clave de su movimiento `entry` (índice `movement_request` ya existente). `authenticated` no lee esa columna: `producers` y `quality_assessments` pasan de `SELECT` de tabla a `SELECT` por columna, como `orders`.
2. **Código de lote generado.** `private.new_lot_code` produce `LT-AAAAMMDD-XXXXXX` (fecha local de Lima de la recepción y seis caracteres de un alfabeto de 31 sin I, L, O, 0 ni 1, tomados de `gen_random_uuid()`). Nadie lo escribe. Si colisiona con un código de otro distribuidor (invisible por RLS), la inserción se reintenta hasta 8 veces dentro de un subbloque, sin error ni información visible. Se agota con `CODIGO_NO_DISPONIBLE`.
3. **Instante de recepción.** `recibir_lote` recibe `p_recibido_en timestamptz`. Debe ser posterior a 2000-01-01 y no futuro. `p_cosecha`, si existe, no puede ser posterior a la fecha local de recepción.

## 3. Privilegios internos nuevos (`ct_ops`)

Solo por columna, sin `DELETE`, y verificados con la lista blanca exacta de `tests/db/access.sql`.

| Tabla | SELECT | INSERT | UPDATE |
|---|---|---|---|
| `producers` | todas las columnas de negocio e `idempotency_key` | responsable, autor, datos, `idempotency_key` | contacto, nombre, procedencia, coordenadas y `archived_at` |
| `coffee_lots` | `id, code, variety, harvest_date, received_at, process_type, received_weight_kg, notes` (más las ya concedidas) | los mismos campos de recepción | **ninguno** |
| `quality_assessments` | todas las columnas de negocio e `idempotency_key` | datos y `idempotency_key` | ninguno |
| `inventory_movements` | `id, lot_id, movement_type, quantity_kg, performed_by, idempotency_key` | las mismas cinco columnas | ninguno |

En `inventory_movements` no se concede `order_id`, `reservation_id`, `reason` ni `is_loss`. Por los `CHECK` del esquema, con esas columnas solo se puede insertar una `entry`: no hay vía de reserva, cierre ni ajuste. Las políticas de la fase 2 (`add_producers`, `add_coffee_lots`, `assess`, `add_movement`) no cambian y se siguen evaluando como defensa adicional, incluida la igualdad exacta del peso de la entrada.

## 4. Contrato de las operaciones

Cada operación existe como `private.<op>` (`SECURITY DEFINER`, propiedad de `ct_ops`, `search_path = ''`) y como `public.<op>` (`SECURITY INVOKER`, solo delega). `EXECUTE` solo para `authenticated`, por firma. Roles permitidos: administrador y distribuidor activos. La identidad sale de `private.session_actor_id()`; nada de lo que envía el navegador (rol, responsable, evaluador, código) se acepta como autoridad.

| Función | Parámetros | Resultado | Reglas |
|---|---|---|---|
| `crear_productor` | `p_clave uuid, p_distribuidor uuid, p_nombre, p_documento, p_telefono, p_departamento, p_provincia, p_distrito, p_localidad, p_finca, p_latitud, p_longitud` (texto) | `uuid` | El distribuidor responsable es la sesión. Solo un administrador indica `p_distribuidor` (debe ser un distribuidor activo); un distribuidor puede omitirlo o nombrarse a sí mismo. Coordenadas en texto: ambas o ninguna, ≤ 6 decimales, latitud ±90 y longitud ±180 |
| `editar_productor` | `p_id` y los mismos datos | `void` | Contacto y documento siempre. Nombre, procedencia y coordenadas solo mientras no haya lotes (fila bloqueada; además lo impone el disparador `guard_producer`). Sin cambios no escribe ni audita |
| `archivar_productor` | `p_id uuid, p_archivar boolean` | `void` | Archivar impide lotes nuevos; restaurar lo permite. Repetir no cambia nada |
| `recibir_lote` | `p_clave uuid, p_productor uuid, p_variedad, p_proceso, p_cosecha date, p_recibido_en timestamptz, p_peso text, p_notas` | `jsonb {id, code}` | El responsable del lote es el del productor. Peso como texto (5.1 del diseño). Lote y entrada en una transacción; el peso de la entrada es exactamente el almacenado |
| `evaluar_lote` | `p_clave uuid, p_lote uuid, p_humedad, p_defectos, p_puntaje, p_clasificacion, p_observaciones` (texto) | `uuid` | Siempre añade una fila. Lo no medido queda `NULL`. Al menos un dato. `assessed_at` y evaluador los pone la base. No certifica |

**Validación numérica.** `private.parse_decimal` opera sobre el texto antes de convertirlo: solo dígitos ASCII, punto opcional (y signo `-` donde se permite), cuenta los ceros finales y rechaza el exceso de decimales sin redondear. Peso: hasta 9 dígitos enteros y 3 decimales, mayor que cero. Porcentajes y puntaje: hasta 100 con 2 decimales. Cadena vacía equivale a «no medido» en los campos opcionales. **Texto:** `private.clean_text` recorta, convierte lo vacío en `NULL`, limita la longitud y rechaza caracteres de control (los saltos de línea solo en notas y observaciones).

**Reintentos.** Cada operación toma `pg_advisory_xact_lock` por actor y clave, relee y reconoce el reintento antes de escribir; no depende de capturar una violación de unicidad. Un reintento idéntico devuelve el registro existente sin escribir ni auditar. La misma clave con otro contenido produce `23505` con el mensaje `IDEMPOTENCIA_CONFLICTO`. Una limitación conocida: si un productor se edita después de crearse, el reintento tardío de su alta (misma clave con los datos originales) se rechaza como conflicto.

**Concurrencia.** `recibir_lote` toma `FOR SHARE` sobre el productor; `editar_productor` y `archivar_productor` toman `FOR UPDATE`. Recibir y archivar o renombrar a la vez se serializan y la segunda operación relee el estado.

**Errores** (el cliente no recibe mensajes internos de PostgreSQL):

| SQLSTATE | Mensaje | Significado |
|---|---|---|
| `42501` | `insufficient_privilege` | Sin sesión o rol operativo, o recurso ajeno **o inexistente** (indistinguibles) |
| `22023` | `invalid_parameter_value` | Parámetro inválido |
| `55000` | `PRODUCTOR_ARCHIVADO`, `PRODUCTOR_CON_LOTES`, `DISTRIBUIDOR_INACTIVO`, `CODIGO_NO_DISPONIBLE`, `PESO_ENTRADA_DISCREPANTE` | Estado incompatible |
| `23505` | `IDEMPOTENCIA_CONFLICTO` | Clave reutilizada con otro contenido |

**Auditoría.** Una fila por operación aceptada, con metadatos de lista cerrada y sin datos personales ni comerciales (identificadores, `code`, campos modificados y `archived`). Los rechazos y los reintentos idénticos no auditan.

## 5. Defensa en profundidad

- `guard_lot` (`BEFORE INSERT` en `coffee_lots`): rechaza un lote de un productor archivado, aunque se insertara por otra vía.
- `guard_producer` (`BEFORE UPDATE` en `producers`): impide cambiar `distributor_id`, `created_by` e `idempotency_key`, y congela nombre y procedencia en cuanto existe un lote.
- Las comprobaciones de función y de disparador se solapan a propósito. Las contrapruebas por mutación quitan cada capa por separado (sobrevive porque la otra la cubre) y ambas a la vez (detectada).

## 6. Pruebas (3.A)

`node tests/db/run.mjs`, clúster efímero, código de salida 0. Nuevo: `tests/db/produccion.sql` (casos F3, aislamiento S06/S07, escritura directa S13, equivalencia entre la RPC pública y la firma delegada S15/S23, plan genérico, atomicidad, colisión de códigos, índices de idempotencia) y los escenarios concurrentes de `tests/db/concurrency.mjs` (mismo reintento simultáneo de alta, recepción y evaluación; recibir contra archivar en ambos órdenes; recibir contra renombrar). Se actualizaron las listas exactas de `access.sql` (firmas y privilegios por columna) y `surface.sql` (funciones y ejecución por firma). En `integrity.sql`, la comprobación de «operaciones no publicadas» ya no incluye las cinco de esta fase y la denegación de `ct_ops` se prueba con una sesión sin identidad verificada.

**Contrapruebas por mutación** (en memoria, sobre un clúster desechable; el repositorio no cambia): 22 mutaciones individuales y 4 combinadas. Detectadas por una prueba: política de igualdad de peso, ausencia de `FOR SHARE`, ausencia de cada bloqueo de reintento, `UPDATE` extra sobre `coffee_lots`, disparador de archivado, otro responsable para un distribuidor, rol de comprador aceptado, un decimal de más, caracteres de control, evaluación vacía, disparador de congelación, reintento que ignora el peso, auditoría con otra acción, índice de idempotencia no único, lectura de la clave de reintento por `authenticated`, distribuidor asignado desde la sesión y distribuidor inactivo. **Equivalentes** (otra capa cubre lo mismo; detectados al quitar ambas): comprobación de archivado solo en la función, igualdad de peso solo en la función y `FOR UPDATE` en `editar_productor` (lo cubre el disparador).

## 7. Limitaciones

1. Nada se ha ejecutado contra Supabase alojado: las llamadas por la Data API (PostgREST), el JWT real y `private.session_actor_id()` dependen de S22, que sigue bloqueada. El acceso protegido continúa cerrado.
2. (Resuelto en 3.B y 3.C, sección 8.) Las lecturas del cliente, los formularios y la trazabilidad existen, pero solo se probaron con Supabase simulado.
3. `recibir_lote` convierte el peso a `numeric(12,3)` solo después de validar el texto; una inserción directa con más decimales se redondearía en la conversión implícita de PostgreSQL, por eso ninguna operación publicada acepta un número en lugar del texto.

## 8. Aplicación (3.B y 3.C)

No se modificó ninguna migración ni prueba de base de datos: la aplicación consume las cinco operaciones tal como las publica 3.A.

### 8.1 Código

| Pieza | Contenido |
|---|---|
| `src/lib/produccion/validation.ts` | Lectura de formularios. Reproduce las reglas de `clean_text` y `parse_decimal` (longitudes, caracteres de control, decimales exactos sin redondear) para dar un mensaje claro antes de viajar a la base; la base repite y decide. Solo lee claves declaradas: `codigo`, `distribuidor` (de un distribuidor), `evaluador`, `precio`, `estado`, `rol`… se ignoran y nunca llegan a una operación |
| `src/lib/produccion/rpc.ts`, `errors.ts` | Llama a la función con la sesión de la persona (nunca con la clave secreta). Traduce SQLSTATE y los mensajes de 4 (`PRODUCTOR_ARCHIVADO`, etc.) a una lista cerrada en español; cualquier otro error produce un mensaje genérico sin detalles de la base |
| `src/lib/produccion/queries.ts`, `rows.ts` | Lecturas directas bajo RLS con columnas explícitas (sin `idempotency_key`, precio ni publicación). Filas con forma inesperada se descartan. Un error de lectura se distingue de una lista vacía, y la trazabilidad falla completa si falla cualquiera de sus lecturas |
| `src/lib/produccion/format.ts` | Kilogramos, porcentajes y fechas en hora de Lima calculadas con UTC-5 fijo, sin depender del ICU del equipo |
| `src/lib/auth/session.ts` | `requireRoles(...)` para módulos compartidos por administración y distribución. Cualquier otro rol vuelve a su panel |
| `src/app/panel/productores/**`, `src/app/panel/lotes/**` | Páginas, formularios y acciones de servidor (`crearProductor`, `editarProductor`, `archivarProductor`, `recibirLote`, `evaluarLote`) |
| `src/components/lot-trace.tsx` | Vista de trazabilidad (solo presentación) |

### 8.2 Decisiones

1. **Clave de reintento desde el servidor.** La página genera el UUID al dibujar el formulario y lo pasa como propiedad, de modo que coincide en el HTML y en la hidratación. Un doble clic reenvía la misma clave y la base devuelve el registro existente. Tras un éxito se estrena otra clave y el formulario se remonta (queda vacío); tras un error se conserva, porque no se guardó nada.
2. **La hora de recepción es obligatoria.** Se escribe en hora de Lima y se envía con el desplazamiento `-05:00`. No hay valor por omisión («ahora»): un reintento con los mismos datos debe producir el mismo instante, o la base lo rechazaría como `IDEMPOTENCIA_CONFLICTO`. Comas decimales no se convierten: el peso exige punto.
3. **Responsable del productor.** Solo la administración ve el selector de distribuidores activos. Para un distribuidor, la acción descarta el campo aunque llegue en el formulario y envía `NULL`; la base lo fija a la sesión.
4. **Productor con lotes.** El formulario muestra nombre, procedencia, finca y coordenadas de solo lectura (se envían igualmente, para que la función reciba el registro completo). Si no se pueden leer los lotes se asume que existen. La base lo impone de todos modos.
5. **Lotes y evaluaciones ajenos.** Se tratan como inexistentes (`notFound()`); los errores `42501` se muestran sin distinguir permiso de inexistencia.
6. **Productor archivado.** No aparece entre las opciones de «Recibir lote» ni ofrece el botón de recepción, pero la base sigue siendo la que lo rechaza.
7. **Personas que no se pueden nombrar.** Un distribuidor solo ve su propio perfil por RLS; quien aparezca en una evaluación o movimiento sin perfil visible se muestra como «Usuario autorizado».
8. **Pedidos asociados.** La trazabilidad lo declara pendiente de la fase 5. No se inventa ni se simula información.
9. **Sin precio, publicación ni saldo.** Pertenecen a las fases 4 y 5. La prueba de presentación comprueba que la vista no los muestra.

### 8.3 Pruebas

`pnpm test`: 301 pruebas (140 nuevas en 3.B y 3.C, sobre las 161 anteriores) con Supabase simulado: validación (límites, decimales exactos, hora de Lima, campos inyectados), traducción de errores, formatos, filas, lecturas (columnas, orden, límite, errores), acciones (compuerta cerrada, sin sesión, comprador, cuenta inactiva, datos inválidos sin llamar a la base, argumentos exactos de cada función, redirección y revalidación), formularios y vista de trazabilidad renderizados en servidor. **Mutaciones** sobre el código (12, todas detectadas): recepción futura aceptada, responsable tomado del formulario, peso cero, mensaje interno expuesto, acciones sin exigir rol (dos), `requireRoles` sin comprobar, truncamiento sobre filas filtradas, trazabilidad que ignora un error, evaluación vacía, humedad sin tope y peso convertido a número. `pnpm test:e2e` añade ocho rutas de la fase 3 a las que se comprueba que la compuerta cerrada redirige sin mostrar datos ni formularios.

### 8.4 Limitaciones

1. **Nada se ha visto con una sesión real.** Las páginas, las lecturas por PostgREST (incluidas las columnas y la política de cada tabla), la hidratación de los formularios y el remonte tras un éxito solo se probaron con Supabase simulado y con renderizado en servidor. Con la compuerta cerrada no hay forma de abrirlas sin S22.
2. **Sin prueba de navegador de los formularios.** El E2E solo comprueba la compuerta y el entorno de Vitest es Node sin DOM. Están probados la acción (argumentos, errores y redirección al lote) y el HTML que dibuja cada formulario (clave oculta, campos, solo lectura), pero **no** el gancho `useIdempotentAction`: que tras un éxito se estrene otra clave y el formulario quede vacío solo se comprueba con una sesión real.
3. **Listas limitadas a 200 filas** (con aviso). No hay paginación ni búsqueda: la fase 7 lo revisa.
4. Las evaluaciones y los movimientos no se paginan. Los nombres de productores y personas se resuelven con consultas adicionales.