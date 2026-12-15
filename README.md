# CaféTrack

Sistema web de gestión y trazabilidad del café en grano. Proyecto universitario de pequeña escala.

## Documentos del proyecto
- `AGENTS.md`: reglas permanentes para el trabajo de Codex.
- `REQUISITOS.md`: alcance, roles, módulos y criterios de aceptación.
- `DATABASE.md`: propuesta inicial de base de datos y reglas transaccionales.
- `PLAN.md`: fases de implementación.
- [Informe de la fase 1](docs/fase-1.md) con los archivos, las versiones instaladas y los resultados de las pruebas.

## Estado y alcance

### Alcance entregado (MVP cerrado en la Fase 4, 14-dic-2026)

Por decisión del usuario el MVP se entrega hasta la **Fase 4**. Incluye: portada, acceso con correo y contraseña, perfiles y roles (administrador, distribuidor, comprador), administración de usuarios e invitaciones, productores, lotes con su entrada inicial, evaluaciones de calidad, trazabilidad e **inventario** (saldos, ajustes y mermas justificados). **No incluye** catálogo, pedidos, reservas, despachos, pagos ni reportes (fases 5 y 6, no iniciadas): el comprador solo tiene un panel vacío.

La concesión `UPDATE(updated_at)` sobre `coffee_lots` para `ct_ops` fue **confirmada por el usuario**. Para probar contra un proyecto Supabase propio: `supabase/migrations/` en orden (o el SQL consolidado que se genere con ellas), `.env.local` con las variables de más abajo y `CAFETRACK_PROTECTED_ACCESS=open`. **Con la compuerta abierta, S22 (verificación contra Supabase real) sigue sin ejecutarse**: ninguna fase está aceptada formalmente y el comportamiento real de Auth, PostgREST y las pantallas con sesión no está verificado. Usar solo un proyecto de pruebas con datos ficticios.
La fase 1 prepara la aplicación. La portada en español muestra el recorrido de un lote y ofrece información del proyecto. Se puede usar sin una cuenta de Supabase.

La fase 4 (inventario) está **implementada en local, pero no aceptada**: saldos físico, reservado, disponible, vendido y merma calculados en la base, ajustes y mermas justificados solo para administración, y las pantallas `/panel/inventario`. Misma situación que la fase 3: probada en un clúster PostgreSQL desechable y con Supabase simulado, con la compuerta cerrada ([diseño de la fase 4](docs/fase-4-diseno.md), migración `20261214000700`).

La fase 3 (productores, lotes y calidad) está **implementada en local, pero no aceptada**. La base de datos (3.A) está probada en un clúster PostgreSQL desechable; las lecturas, acciones y pantallas (3.B y 3.C) están probadas con Supabase simulado y con la compuerta cerrada: [diseño de la fase 3](docs/fase-3-diseno.md) y migración `20261214000600`. Nada de esto se ha ejecutado contra Supabase alojado ni se ha visto en un navegador con una sesión real, porque el acceso protegido sigue cerrado (S22).

La fase 2 está **en curso y no está aceptada**. Existen el esquema de PostgreSQL con RLS, sus pruebas locales y el código de acceso con correo y contraseña, pero el acceso protegido (`/acceso`, `/panel/**`, `/perfil`) permanece **cerrado**: falta la prueba S22 en un proyecto Supabase alojado de pruebas ([diseño](docs/fase-2-diseno.md), 6.1). Las operaciones comerciales pertenecen a las fases 3 a 6.

## Instalación reproducible

Usa Node.js **24.24.0** y pnpm **11.25.0**. Abre una terminal en la carpeta que contiene `package.json` y `pnpm-lock.yaml`.

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile --strict-peer-dependencies
pnpm dev
```

Abre [la portada local](http://localhost:3000). Detén el servidor con Ctrl+C antes de iniciar las pruebas de navegador, que levantan su propia instancia de desarrollo.

Las versiones directas están fijadas en [package.json](package.json) y la resolución completa en [pnpm-lock.yaml](pnpm-lock.yaml). Conserva ambos archivos. [pnpm-workspace.yaml](pnpm-workspace.yaml) activa la comprobación estricta de motores y dependencias entre paquetes, guarda versiones exactas y autoriza la instalación nativa de `sharp` para optimizar imágenes. La política de antigüedad mínima de paquetes está activa. Existe una excepción acotada y temporal (`minimumReleaseAgeExclude`) para 13 versiones ya fijadas en el archivo de bloqueo, publicadas el 14-dic-2026. Retírala cuando cumplan la antigüedad mínima (desde el 15-dic-2026 17:30 UTC).

## Estructura

| Ruta | Contenido |
| --- | --- |
| `src/app/` | Next.js App Router, diseño general, portada, icono y estilos Tailwind CSS |
| `src/components/` | Diálogo de información, estructura de las páginas privadas y componentes de formulario (`ui/`) |
| `src/lib/auth/` | Compuerta, roles, validación, perfil, sesión del servidor y manejador del proxy |
| `src/proxy.ts` | Renueva cookies de sesión y orienta la navegación en `/acceso`, `/panel/**` y `/perfil`. No autoriza |
| `src/lib/produccion/` | Fase 3: validación de formularios, lecturas bajo RLS, traducción de errores, formatos y la llamada a las funciones de la base |
| `src/app/panel/productores/`, `src/app/panel/lotes/` | Fase 3: listados, fichas, formularios, acciones de servidor y trazabilidad del lote |
| `src/lib/inventario/`, `src/app/panel/inventario/` | Fase 4: saldos (lectura bajo RLS), validación de ajustes y mermas, acciones de servidor y pantallas de inventario |
| `src/lib/supabase/` | Configuración compartida y clientes separados de navegador y servidor |
| `public/finca.png` | [Ilustración de portada](docs/ilustracion.md) |
| `tests/unit/` | Configuración, clientes, compuerta, sesión, acciones y proxy con Vitest y Supabase simulado |
| `tests/db/` | Pruebas de PostgreSQL en un clúster desechable (`produccion.sql` cubre la fase 3) |
| `supabase/migrations/` | Migraciones versionadas. La `0600` publica las operaciones de la fase 3 y la `0700`, las de la fase 4 |
| `tests/security/` | Análisis del paquete de cliente en busca de secretos |
| `tests/e2e/` | Navegación e interacción con Playwright |

Las fuentes DM Sans y Source Serif 4 se sirven localmente desde los paquetes de Fontsource. Los iconos de interfaz son de Lucide React.

## Supabase

La portada, las pruebas y la compilación funcionan con las dos variables ausentes o en blanco. Para configurar los clientes, copia `.env.example` como `.env.local` sin reemplazar un archivo existente y completa las dos variables.

| Variable | Valor esperado |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Origen HTTPS del proyecto sin rutas ni credenciales. Se admite HTTP en localhost, 127.0.0.1 y [::1]. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Clave publicable de Supabase que empieza por `sb_publishable_` |
| `SUPABASE_SECRET_KEY` | Solo servidor y solo para invitar y consultar cuentas de Auth (ver más abajo). Empieza por `sb_secret_`. Opcional mientras la compuerta esté cerrada |
| `CAFETRACK_PROTECTED_ACCESS` | Solo servidor, nunca `NEXT_PUBLIC_`. Cerrada por defecto: solo el valor exacto `open` abre el acceso. **No abrir sin la evidencia de S22.** Con la compuerta cerrada, `/acceso`, `/panel/**` y `/perfil` llevan a `/acceso-cerrado` |

Los dos valores `NEXT_PUBLIC_*` son públicos. Nunca uses claves privadas, contraseñas o la clave `service_role` en variables `NEXT_PUBLIC_*`. El archivo `.env.local` está excluido del control de versiones. Reinicia el servidor después de un cambio y vuelve a compilar para producción.

[La configuración de Next.js](next.config.ts) valida el par antes de compilar si se proporciona algún valor. Las fábricas validan también al invocarse. Una configuración incompleta o con un formato inválido produce un error sin incluir la clave. La validación local no comprueba la existencia del proyecto remoto.

- [Cliente de navegador](src/lib/supabase/client.ts) para componentes de cliente, con la clave publicable.
- [Cliente de servidor](src/lib/supabase/server.ts) protegido por `server-only`. Crea una instancia por petición y lee sus cookies. Cuando un manejador le proporciona una `NextResponse`, escribe en ella las cookies y las cabeceras de caché recibidas del SDK. Debe devolverse esa misma respuesta.
- [Cliente de acciones](src/lib/supabase/server.ts) (`createActionClient`) para acciones de servidor, que pueden escribir cookies.
- Acceso y perfil (fase 2.B.2): inicio y cierre de sesión (solo la sesión local), panel mínimo por rol y edición de nombre y teléfono. El rol se lee de `profiles` en cada petición y nunca de metadatos ni de formularios. Editar el contacto obliga a iniciar sesión de nuevo (decisión de 2.A). **Sin verificar contra Supabase real**: las pruebas usan Supabase simulado.
- Administración de usuarios e invitaciones (fase 2.B.3), solo para administradores y detrás de la misma compuerta: `/panel/admin/usuarios` lista perfiles, invita por correo, completa registros de cuentas de Auth sin perfil, cambia el rol y habilita o inactiva. La clave secreta ([admin.ts](src/lib/supabase/admin.ts), con `server-only`) solo invita y consulta cuentas de Auth. Los cambios de perfil se hacen con la sesión del administrador mediante las funciones de PostgreSQL, que deciden la autorización final (último administrador, cuenta propia, vínculos comerciales). El perfil copia el correo de Auth, el rol nunca viaja en `user_metadata` y una cuenta solo se habilita si su correo ya fue verificado.
- Enlace de invitación: `/auth/confirmar` acepta solo `type=invite`, crea la sesión y lleva a `/auth/definir-contrasena`. Tras definir la contraseña (12 a 72 caracteres) se cierra esa sesión y hay que ingresar con la contraseña. **Sin verificar contra Supabase real.**

### Invitaciones: configuración requerida en Supabase

| Dato | Valor |
| --- | --- |
| `SUPABASE_SECRET_KEY` | Clave secreta `sb_secret_...` en el entorno del servidor. Nunca `NEXT_PUBLIC_*`, nunca en el repositorio, nunca en el navegador |
| Plantilla «Invite user» | Enlace `{{ .SiteURL }}/auth/confirmar?token_hash={{ .TokenHash }}&type=invite`. La invitación no envía `redirectTo`: el destino lo fija la plantilla |
| Site URL | El origen de la aplicación |
| Alta pública | Desactivada. Las cuentas solo se crean por invitación |

El primer administrador se crea con `supabase/maintenance/primer-admin.sql` (un solo uso).

### Operaciones de la fase 3 (base de datos)

Las escrituras de productores, lotes y evaluaciones solo existen como funciones (nunca como escritura directa de tablas). Se llaman con la sesión del usuario, mediante `supabase.rpc`, y la base decide la autorización final.

| Función pública | Qué hace | Quién |
| --- | --- | --- |
| `crear_productor`, `editar_productor`, `archivar_productor` | Alta, edición y archivo de productores | Administrador y distribuidor responsable |
| `recibir_lote` | Crea el lote y su única entrada inicial en una transacción. El peso se envía como **texto** y el código lo genera la base | Administrador y distribuidor responsable del productor |
| `evaluar_lote` | Añade una evaluación de calidad. Lo no medido queda vacío | Administrador y distribuidor responsable del lote |

Cada una lleva una clave de reintento (`uuid`) para que un doble envío no duplique el registro. Contrato, errores y privilegios: [docs/fase-3-diseno.md](docs/fase-3-diseno.md). Esta migración añade la columna `idempotency_key` a `producers` y `quality_assessments`.

### Productores, lotes y calidad (pantallas de la fase 3)

Disponibles solo para administradores y distribuidores, y solo con la compuerta abierta (hoy cerrada). Los paneles `/panel/admin` y `/panel/distribuidor` enlazan a ellas.

| Ruta | Qué hace |
| --- | --- |
| `/panel/productores`, `/nuevo`, `/[id]` | Lista, alta, ficha, edición y archivo de productores. Con lotes registrados solo se editan documento y teléfono. La administración elige el distribuidor responsable; un distribuidor nunca lo elige |
| `/panel/lotes`, `/nuevo` | Lista de lotes y recepción. El código, el responsable y la entrada inicial de inventario los fija la base. La recepción se escribe en hora de Lima y el peso, con punto decimal, viaja como texto |
| `/panel/lotes/[id]` | Trazabilidad: lote, productor y procedencia, distribuidor responsable, historial de evaluaciones (la más reciente primero) y movimientos de inventario. Permite añadir evaluaciones. Los pedidos asociados llegan con la fase 5 |

Las lecturas son directas bajo RLS con la sesión de la persona (sin clave secreta): un registro ajeno se muestra igual que uno inexistente (404). Las escrituras pasan siempre por las funciones de la base. El formulario lleva una clave de reintento que nace en el servidor: un doble clic o un reintento devuelve el registro ya creado, y tras un éxito el formulario se vacía y estrena otra clave. Las evaluaciones son registros internos y no constituyen una certificación; lo no medido se muestra como «—», distinto de cero.

### Operaciones de la fase 4 (inventario)

| Función pública | Qué hace | Quién |
| --- | --- | --- |
| `ajustar_inventario` | Entrada o salida justificada (`adjustment_in` / `adjustment_out`). Motivo obligatorio; los kg viajan como **texto** con punto (hasta 9 enteros y 3 decimales) | Solo administración |
| `registrar_merma` | Salida por pérdida (`adjustment_out` con `is_loss`). Motivo obligatorio | Solo administración |
| `saldos_inventario` | Lectura de físico, reservado, disponible, vendido y merma por lote, bajo RLS (un distribuidor solo ve los suyos) | Administración y distribuidor |

Fórmulas: físico = entradas + ajustes de entrada − ajustes de salida − despachos; reservado = reservas − liberaciones − despachos; disponible = físico − reservado. Una salida o merma nunca consume lo reservado (`STOCK_INSUFICIENTE`) y una entrada no puede superar 999 999 999.999 kg (`STOCK_EXCEDIDO`). Cada operación lleva una clave de reintento: repetirla con el mismo contenido devuelve el mismo movimiento sin duplicar ni auditar. Un disparador (`guard_stock`) protege además la invariante `0 ≤ reservado ≤ físico` ante inserciones por otra vía. Esta migración añade a `ct_ops` solo lecturas e inserciones por columna sobre `is_loss` y `reason`, y `UPDATE(updated_at)` en `coffee_lots` para el bloqueo por fila: detalle y justificación en [docs/fase-4-diseno.md](docs/fase-4-diseno.md).

### Inventario (pantallas de la fase 4)

Solo con la compuerta abierta (hoy cerrada), para administradores y distribuidores.

| Ruta | Qué hace |
| --- | --- |
| `/panel/inventario` | Totales y tabla de saldos por lote (hasta 200 filas, con aviso si hay más) |
| `/panel/inventario/[id]` | Saldo del lote y libro de movimientos con motivo y responsable. La administración puede registrar ajustes y mermas; el distribuidor solo consulta. Un lote ajeno se muestra como inexistente (404) |

La ficha de trazabilidad `/panel/lotes/[id]` incluye ahora el saldo. No hay precio, catálogo ni pedidos en estas pantallas (fases 5 y 6). Las reservas, liberaciones y despachos llegan con la fase 5: aquí solo se leen.

## Validaciones

| Comando | Qué comprueba |
| --- | --- |
| `pnpm lint` | ESLint en el código y las pruebas. Falla también ante advertencias. |
| `pnpm typecheck` | Generación de tipos de rutas y comprobación de TypeScript en modo estricto sin emitir JavaScript |
| `pnpm test` | Vitest en Node.js con valores ficticios y sin acceso a Supabase remoto |
| `pnpm test:db` | Pruebas de PostgreSQL (esquema, RLS, privilegios, integridad y concurrencia) en un clúster desechable local. Requiere `PG_BIN` con los binarios de PostgreSQL 17 o tenerlos en el `PATH`. Nunca usa Supabase |
| `pnpm test:bundle` | Tras `pnpm build`, busca claves secretas y nombres de variables de servidor en `.next/static` |
| `pnpm test:e2e` | Portada, diálogo y acceso cerrado (todas las rutas privadas, incluidas las de las fases 3 y 4, sin datos ni formularios) en tres tamaños de pantalla |
| `pnpm build` | Compilación de producción de Next.js |
| `pnpm start` | Servidor de producción después de compilar |
| `pnpm audit` | Consulta de avisos conocidos en el registro de npm. Requiere red. |

### Playwright

Playwright inicia Next.js en `127.0.0.1:3210`. El puerto debe estar libre. En Windows con Edge instalado se puede ejecutar en PowerShell de la siguiente manera.

```powershell
$env:PLAYWRIGHT_CHANNEL = "msedge"
pnpm test:e2e
```

La variable se aplica a esa sesión de PowerShell. Para usar el Chromium administrado por Playwright, abre una terminal sin esa variable, ejecuta `pnpm exec playwright install chromium` una vez y luego `pnpm test:e2e`. Las capturas y trazas de fallos quedan en `test-results/`. Los tamaños corresponden a ventanas simuladas de 375 × 812, 820 × 1180 y 1440 × 900.

### Reglas de ESLint

[eslint.config.mjs](eslint.config.mjs) usa la configuración plana de ESLint 10 con los complementos directos aprobados. La versión de TypeScript se mantiene en 6.0.3 para respetar el rango de `typescript-eslint`. Se evitan los complementos transitivos de `eslint-config-next` que no declaran compatibilidad con ESLint 10.

- `@eslint/js` con `recommended` detecta errores comunes como asignaciones inválidas y código inalcanzable.
- `typescript-eslint` con `recommended` revisa los archivos TS y TSX, incluidos los tests. Se exige `consistent-type-imports` para separar las importaciones de tipos.
- `@next/eslint-plugin-next` con `core-web-vitals` revisa el uso de páginas, imágenes y recursos de Next.js en `src/`.
- `eslint-plugin-react-hooks` con `flat.recommended` revisa las reglas de Hooks, dependencias de efectos, pureza e inmutabilidad en `src/`.
- Se excluyen las salidas generadas, informes de pruebas, cobertura y `next-env.d.ts`. El control de accesibilidad de esta fase incluye interacción por teclado y recuperación del foco con Playwright. No hay un complemento general de accesibilidad instalado.

La configuración de Next.js evita que el servidor de desarrollo modifique automáticamente `AGENTS.md`. También desactiva los recordatorios automáticos de actualización para agentes. La revisión de seguridad del proyecto incluye `pnpm audit`.

## Reglas aprobadas para el desarrollo posterior

Los [requisitos](REQUISITOS.md) recogen ajustes autorizados y justificados, mermas controladas, historial de pagos ante anulaciones y devoluciones y trazabilidad de lotes totalmente vendidos. El MVP será web y responsive, sin aplicación nativa, funcionamiento offline, procesamiento electrónico de pagos ni integraciones externas.
