# CLAUDE.md — CaféTrack

Las reglas permanentes están en [AGENTS.md](AGENTS.md), que es la fuente de verdad. Este archivo las resume
para las sesiones de Claude Code. Si hay discrepancia, prevalece `AGENTS.md`.

## Orden de lectura y prioridad

1. [AGENTS.md](AGENTS.md): reglas permanentes.
2. [docs/fase-2-diseno.md](docs/fase-2-diseno.md), Revisión 6: diseño de datos y seguridad aprobado. Prevalece
   sobre `DATABASE.md` y sobre el estado anterior de `PLAN.md` y `README.md`.
3. [docs/fase-3-diseno.md](docs/fase-3-diseno.md): contrato de las cinco operaciones de la fase 3 y, en la sección 8, la aplicación (3.B y 3.C).
4. [docs/fase-4-diseno.md](docs/fase-4-diseno.md): contrato de `ajustar_inventario`, `registrar_merma` y `saldos_inventario`, aplicación y limitaciones de la fase 4.
5. [RELEVO.md](RELEVO.md): estado actual y punto de reanudación.
6. [PLAN.md](PLAN.md), [REQUISITOS.md](REQUISITOS.md), [DATABASE.md](DATABASE.md) y [README.md](README.md).
7. `supabase/migrations/` y `tests/db/`.

## Metodología por fases (obligatoria)

- Antes de cada fase o subfase: explicar qué se desarrollará, qué archivos se modificarán, los riesgos y cómo
  se comprobará. **Esperar la aprobación del usuario** antes de implementar.
- No avanzar a la siguiente fase sin aprobación expresa.
- Al cerrar una fase: ejecutar `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` (y `pnpm test:e2e`
  y `node tests/db/run.mjs` cuando corresponda). Añadir pruebas para la lógica nueva. Resumir archivos,
  decisiones, comandos, resultados reales y limitaciones. Nunca ocultar un fallo ni marcar como terminado
  algo que no esté implementado y probado.

## Reglas del proyecto (resumen de AGENTS.md)

- Proyecto universitario pequeño: solución sencilla, segura y mantenible. Sin microservicios ni Kubernetes.
- Stack: Next.js (App Router), React, TypeScript, Tailwind CSS, Supabase (Auth + PostgreSQL), Vitest, Playwright.
- Interfaz en español, moneda PEN (S/), pesos en kg. `NUMERIC` para cantidades y dinero, nunca `float`.
- Datos de demostración siempre marcados como ficticios. No inventar datos reales.
- Secretos: nunca `SUPABASE_SERVICE_ROLE_KEY` en código cliente ni en el repositorio.
- Permisos validados en servidor y con RLS. Nunca confiar en rol, precio, subtotal, total o cantidad del navegador.
- Inventario y pedidos: operaciones atómicas, seguras ante concurrencia e idempotentes. Sin inventario
  negativo, sobreventa ni doble despacho.
- Migraciones SQL versionadas. Se corrige con una migración nueva y no editando una ya aplicada. Sin cambios
  manuales en producción.
- Componentes pequeños, tipados y reutilizables, con estados de carga, error, vacío y éxito.
- No eliminar ni sobrescribir trabajo existente sin explicarlo y pedir autorización. No hay Git local: hacer
  copia de seguridad antes de editar.
- Actualizar README y la documentación técnica cuando cambien la instalación, las variables, el esquema,
  los permisos o los flujos.

## Restricciones vigentes (Fase 2)

- No desplegar ni ejecutar nada contra Supabase alojado.
- No ampliar permisos generales ni desactivar RLS para hacer pasar pruebas. Cualquier concesión a `ct_ops` o
  `ct_identity` debe ser mínima, por columna y estar cubierta por la prueba de lista blanca de `tests/db/access.sql`.
- S22 está **bloqueada** (no hay proyecto alojado de pruebas). Las rutas protegidas siguen cerradas y la
  Fase 2 no puede declararse aceptada.
- Las Fases 3 y 4 están implementadas en local y **no aceptadas** (dependen de S22). No iniciar las Fases 5–6 sin aprobación expresa.
- `tests/db/auth.sql` y `tests/db/fixtures.sql` simulan Auth: **solo** se ejecutan en el clúster efímero de
  `tests/db/run.mjs`, nunca en Supabase ni en una base existente.

## Pruebas de base de datos

`node tests/db/run.mjs` crea un clúster PostgreSQL 17 desechable en 127.0.0.1, aplica `auth.sql`, las
migraciones, `fixtures.sql` y `access.sql`, y luego lo elimina. Requiere `PG_BIN` (en esta máquina,
`C:\pgsql\bin`) o los binarios en el `PATH`.
