# CaféTrack — Requisitos funcionales y técnicos

## 1. Propósito
CaféTrack es una aplicación web para registrar, administrar y consultar la trazabilidad del café en grano. Permitirá seguir cada lote desde el productor y su cosecha hasta la evaluación de calidad, inventario, pedidos, ventas y comprador.

Es un proyecto universitario de pequeña escala. La primera versión debe ser un MVP online, adaptable a celulares, tabletas y computadoras. No implementar todavía modo offline, pasarela de pagos, aplicación móvil nativa ni integraciones externas.

## 2. Usuarios y roles
### Administrador
- Acceso general a la operación.
- Gestiona usuarios, distribuidores, productores, lotes, inventario, pedidos, pagos y reportes.
- Puede revisar auditoría y realizar ajustes autorizados y justificados.

### Distribuidor
- Registra productores y lotes bajo su responsabilidad.
- Registra evaluaciones de calidad.
- Administra su inventario, disponibilidad, catálogo, pedidos y pagos.
- Solo consulta y modifica los registros que le corresponden, salvo permisos expresos del administrador.

### Comprador
- Consulta el catálogo de lotes disponibles, origen, calidad y precio.
- Crea solicitudes de pedido.
- Consulta sus propios pedidos, estados y pagos.
- No modifica lotes ni inventario.

Los productores no necesitan cuenta para el MVP. Sus datos se registran por un distribuidor o administrador.

## 3. Módulos
1. Inicio de sesión y perfiles con roles.
2. Panel principal diferente según rol.
3. Registro y consulta de productores y procedencia.
4. Registro y administración de lotes de café.
5. Evaluaciones de calidad vinculadas a los lotes.
6. Inventario y movimientos.
7. Catálogo de café disponible.
8. Pedidos y ventas.
9. Pagos y saldos.
10. Reportes y trazabilidad por lote.

## 4. Datos de negocio
### Productor
Nombre, documento opcional, teléfono, departamento, provincia, distrito, localidad, finca/parcela y coordenadas opcionales.

### Lote
Código único, productor, distribuidor responsable, variedad, fecha de cosecha, fecha de recepción, proceso (lavado, natural o honey), peso recibido, unidad kg, estado y observaciones.

### Calidad
Una evaluación puede registrar humedad, porcentaje de defectos, puntaje de catación, clasificación, observaciones, fecha y usuario evaluador. Los valores deben poder quedar vacíos mientras no se hayan medido. No inventar puntajes ni certificar automáticamente un lote.

### Pedido
Comprador, distribuidor vendedor, fecha, estado, moneda PEN, total calculado en servidor y detalle de uno o más lotes con cantidad en kg y precio por kg.

### Pagos
Monto, método, estado, fecha y pedido asociado. El MVP registra pagos; no procesa dinero electrónicamente.

## 5. Reglas de negocio críticas
- Moneda: PEN (S/). Peso: kg.
- Cada lote tiene código único.
- Los importes y cantidades usan tipos decimales exactos en PostgreSQL (`NUMERIC`).
- El subtotal de cada línea es cantidad × precio por kg. El total del pedido se calcula y valida en servidor/DB; nunca se confía en el total del cliente.
- Un pedido puede incluir varios lotes.
- Estados sugeridos de pedido: `pendiente`, `confirmado`, `en_despacho`, `entregado`, `cancelado`. Si se necesita `rechazado`, documentar su transición y efecto.
- Al confirmar un pedido, reservar la cantidad solicitada. La reserva reduce lo disponible para otros pedidos, pero no representa todavía una salida física.
- Al cancelar un pedido confirmado, liberar su reserva.
- Al completar la entrega, convertir la reserva en salida definitiva, exactamente una vez.
- No permitir reservar más que el inventario disponible, inventario negativo ni cantidades no positivas.
- Evitar duplicados por doble clic, reintentos o concurrencia. Las operaciones críticas deben ser transaccionales y contar con protección idempotente.
- Los movimientos de inventario son el registro histórico de entradas, reservas, liberaciones, salidas y ajustes. No permitir editar el saldo directamente desde la interfaz.
- Solo el administrador podrá autorizar y realizar ajustes en el MVP. Cada ajuste conservará el motivo, la fecha y el usuario responsable.
- Las mermas se registrarán como movimientos de ajuste negativo identificados como merma. Tendrán las mismas autorizaciones y justificación que los demás ajustes. No podrán consumir kg reservados ni dejar saldo negativo.
- Las anulaciones y devoluciones de pagos conservarán el pago original y el historial de cambios, con monto, fecha, motivo y responsable. El saldo reflejará el efecto de cada operación sin borrar movimientos previos.
- La trazabilidad debe mostrar productor, procedencia, evaluaciones, distribuidor responsable, movimientos y pedidos asociados.
- Al vender todo el café de un lote se retirará de la oferta disponible, pero su historial completo seguirá siendo consultable según los permisos de cada rol.
- Los datos de demostración deben estar marcados como ficticios.

## 6. Seguridad
- Supabase Auth para autenticación.
- RLS habilitada en todas las tablas con datos privados.
- El rol se asigna/controla desde un flujo administrativo seguro; un usuario no puede elevar sus permisos modificando su perfil desde el cliente.
- El comprador solo ve sus propios pedidos y pagos.
- El distribuidor solo accede a sus productores, lotes, evaluaciones, inventario y pedidos autorizados.
- El administrador tiene permisos generales según políticas explícitas.
- Validar autorización en servidor además de RLS.
- La clave `service_role` solo puede existir en entorno servidor seguro y nunca en navegador.
- Usar variables de entorno; incluir únicamente nombres de variables de ejemplo en `.env.example`.
- Validar y normalizar entradas. Mostrar errores comprensibles sin filtrar información sensible.

## 7. Interfaz
- Diseño sobrio, moderno y profesional; paleta sugerida: verde café, beige, blanco y gris oscuro.
- Navegación lateral en escritorio y navegación compacta en móvil.
- Formularios claros, tablas legibles, búsqueda, filtros y paginación.
- Incluir estados de carga, error, vacío y confirmación.
- Dashboard con indicadores reales consultados de la base de datos: lotes, kg disponibles, pedidos pendientes, compras/ventas y evolución.
- No mostrar estadísticas ficticias como si fueran datos reales.

## 8. Reportes
- Inventario disponible, reservado y vendido.
- Pedidos y ventas por periodo y estado.
- Compras del comprador.
- Productores y lotes.
- Calidad por lote.
- Filtros por fecha, productor, distribuidor y estado.
- Exportación CSV para los reportes principales, si el alcance y tiempo lo permiten.

## 9. Arquitectura prevista
- Next.js con App Router, React y TypeScript.
- Tailwind CSS para estilos.
- Supabase Auth y PostgreSQL.
- Vitest para pruebas unitarias y Playwright para pruebas E2E.
- Despliegue previsto en Vercel y Supabase.
- Mantener una sola aplicación modular; no usar microservicios.

Codex debe confirmar versiones estables compatibles al iniciar el proyecto y explicar cualquier cambio de stack antes de aplicarlo.

## 10. Pruebas de aceptación mínimas
- Inicio/cierre de sesión y redirección por rol.
- Un comprador no puede acceder a datos de otro comprador.
- Un distribuidor no puede leer ni modificar datos privados de otro distribuidor.
- Un comprador no puede cambiar inventario.
- Crear productor, lote y evaluación de calidad.
- Consultar la trazabilidad completa de un lote.
- Crear pedido con varios lotes y calcular subtotales/total correctamente.
- Confirmar pedido reserva inventario.
- Cancelar pedido confirmado libera la reserva.
- Entregar pedido descuenta la reserva como salida una sola vez.
- Dos solicitudes concurrentes no pueden sobre-reservar un lote.
- No se permiten cantidades negativas ni ventas superiores a lo disponible.
- Registrar pagos y consultar saldo.
- Denegar un ajuste sin autorización o sin motivo y comprobar que una merma válida quede registrada sin afectar las reservas.
- Verificar que una anulación o devolución conserve el pago original y actualice el saldo una sola vez.
- Consultar la trazabilidad completa después de vender el último kg de un lote.
- Las políticas RLS y operaciones críticas tienen pruebas.
- `lint`, `typecheck`, pruebas y build terminan correctamente.

## 11. Fuera del alcance del MVP
- Aplicación móvil nativa.
- Operación offline y sincronización posterior.
- Pagos electrónicos o conexión bancaria.
- Integraciones con sistemas externos.
- Blockchain, IoT o certificaciones automáticas.
- Infraestructura distribuida o microservicios.

## 12. Forma de trabajo solicitada a Codex
Primero inspecciona la carpeta y lee todos los documentos. No programes todavía. Devuelve:
1. Resumen de requisitos y roles.
2. Arquitectura propuesta y estructura de carpetas.
3. Esquema de base de datos y relaciones.
4. Estrategia de autenticación, autorización y RLS.
5. Diseño transaccional para reservas, cancelaciones y entregas.
6. Riesgos, supuestos y decisiones que requieren confirmación.
7. Plan de implementación por fases con entregables y pruebas.

Espera aprobación antes de crear o modificar archivos de implementación.
