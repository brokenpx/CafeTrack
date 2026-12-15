# CaféTrack — Plan de implementación

## Fase 0 — Revisión y planificación
- [x] Leer todos los documentos.
- [x] Revisar decisiones pendientes del esquema y reglas de inventario.
- [x] Proponer arquitectura, estructura de carpetas, migraciones y plan de pruebas.
- [x] Recibir aprobación del usuario para la fase 1.

## Fase 1 — Base del proyecto
- [x] Crear Next.js + TypeScript + Tailwind y una portada responsive.
- [x] Configurar Supabase cliente/servidor con variables de entorno y verificar localmente con valores ficticios.
- [x] Añadir `.env.example` sin secretos.
- [x] Configurar lint, typecheck, Vitest, Playwright y estructura inicial.
- [x] Crear README de instalación y comprobar la instalación limpia con el archivo de bloqueo.

La conexión a un proyecto real de Supabase queda sin verificar. La fase 2 requiere aprobación expresa.

## Fase 2 — Base de datos y seguridad
Estado (14-dic-2026): implementada y probada en local; **no aceptada**. Falta S22 (proyecto Supabase alojado de pruebas), por lo que el acceso protegido sigue cerrado. Ver RELEVO.md.
- [ ] Crear migraciones para las 10 tablas. (Hechas y probadas en PostgreSQL local; sin aplicar en Supabase.)
- [ ] Añadir claves foráneas, índices, restricciones y funciones necesarias. (Local; sin Supabase.)
- [ ] Habilitar y probar RLS. (Local; falta S22 y las pruebas por HTTP.)
- [ ] Implementar autenticación y perfiles/roles seguros. (Código y pruebas con Supabase simulado; sin verificar contra Auth real.)
- [ ] Probar aislamiento entre usuarios y distribuidores. (Matrices SQL locales; falta la Data API real.)

## Fase 3 — Productores, lotes y calidad
Estado (14-dic-2026): **implementada en local, no aceptada.** 3.A (base de datos: migración 0600, funciones, pruebas SQL y de concurrencia) probada en un clúster PostgreSQL desechable. 3.B (lecturas, validación y acciones de servidor) y 3.C (pantallas de productores, lotes, calidad y trazabilidad) implementadas y probadas con Supabase simulado ([diseño](docs/fase-3-diseno.md), sección 8). S22 sigue bloqueada y el acceso protegido cerrado: ninguna pantalla se ha visto con una sesión real ni contra Supabase, así que ningún elemento puede marcarse como completado. `recibir_lote` ya crea la entrada inicial del inventario (cubre el primer elemento de la fase 4).
- [ ] CRUD de productores.
- [ ] Registro y consulta de lotes.
- [ ] Evaluaciones de calidad múltiples por lote.
- [ ] Vista de trazabilidad del lote.
- [ ] Validaciones y pruebas.

## Fase 4 — Inventario
Estado (14-dic-2026): **implementada en local, no aceptada.** Migración `20261214000700` (saldos en la base, ajuste y merma solo para administración, disparador de defensa y bloqueo por fila de lote), pruebas SQL y de concurrencia en un clúster PostgreSQL desechable, lecturas, acciones y pantallas `/panel/inventario` probadas con Supabase simulado ([diseño](docs/fase-4-diseno.md)). S22 sigue bloqueada y el acceso protegido cerrado: nada se ha ejecutado contra Supabase ni visto con una sesión real, así que ningún elemento puede marcarse como completado. `archivar_lote` y `actualizar_oferta` pasan a la fase 5; reservas, liberaciones y despachos (y su disponibilidad agregada) también son de la fase 5.
- [ ] Registrar entrada inicial.
- [ ] Consultar disponible, reservado y vendido.
- [ ] Movimientos y ajustes justificados.
- [ ] Operaciones atómicas e idempotentes.
- [ ] Pruebas de concurrencia y no negatividad.

## Fase 5 — Catálogo, pedidos y ventas
- [ ] Catálogo según permisos y disponibilidad.
- [ ] Crear pedidos con uno o varios lotes del mismo distribuidor.
- [ ] Calcular subtotales y total en servidor.
- [ ] Confirmar/reservar, cancelar/liberar y entregar/despachar.
- [ ] Historial de estados.
- [ ] Pruebas de sobreventa, doble clic y reintentos.

## Fase 6 — Pagos y reportes
- [ ] Registrar pagos y estados.
- [ ] Calcular saldo pendiente.
- [ ] Reportes con filtros.
- [ ] Exportación CSV si el tiempo lo permite.
- [ ] Validar permisos de reportes.

## Fase 7 — Interfaz y experiencia
- [ ] Dashboard por rol con datos reales.
- [ ] Diseño responsive.
- [ ] Estados de carga, error, vacío y éxito.
- [ ] Accesibilidad básica y mensajes claros.
- [ ] Revisión en móvil, tablet y escritorio.

## Fase 8 — Verificación y entrega
- [ ] Ejecutar lint, typecheck, pruebas unitarias, integración y E2E.
- [ ] Ejecutar build de producción.
- [ ] Corregir errores y documentar limitaciones.
- [ ] Completar instrucciones de despliegue.
- [ ] Revisar que no haya secretos ni datos ficticios presentados como reales.

## Criterio de cierre
Una fase solo se considera completada cuando su funcionalidad está implementada, probada y documentada. Codex debe informar resultados reales de los comandos ejecutados.
