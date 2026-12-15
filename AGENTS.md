# Instrucciones permanentes para Codex — CaféTrack

Antes de modificar código:
1. Lee `REQUISITOS.md`, `DATABASE.md`, `PLAN.md` y `README.md`.
2. Resume lo que entendiste y señala contradicciones, riesgos o decisiones pendientes.
3. Propón un plan por fases y espera aprobación antes de implementar la primera fase.

## Reglas de trabajo
- Proyecto universitario pequeño: prioriza una solución sencilla, segura, mantenible y funcional. Evita microservicios, Kubernetes y complejidad innecesaria.
- Stack previsto: Next.js (App Router), React, TypeScript, Tailwind CSS, Supabase (Auth + PostgreSQL), Vitest y Playwright.
- Interfaz en español; moneda PEN (S/); pesos en kilogramos (kg).
- No inventes datos reales. Los datos de demostración deben identificarse como ficticios.
- No expongas secretos. Nunca incluyas `SUPABASE_SERVICE_ROLE_KEY` en código cliente ni la subas al repositorio.
- Valida permisos en servidor y mediante RLS. Nunca confíes en el rol, precio, subtotal, total o cantidad enviados por el navegador.
- Las operaciones de inventario y pedidos deben ser atómicas, seguras ante concurrencia e idempotentes cuando corresponda.
- No permitas inventario negativo, sobreventa ni doble despacho.
- Mantén migraciones SQL versionadas. No hagas cambios manuales no documentados en producción.
- Usa `NUMERIC` para cantidades y dinero; evita cálculos monetarios con `float`.
- Mantén los componentes pequeños, tipados y reutilizables. Maneja estados de carga, error, vacío y éxito.
- No marques una funcionalidad como terminada si no está implementada y probada.
- No elimines ni sobrescribas trabajo existente sin explicar el motivo y pedir autorización cuando pueda perderse información.

## Calidad obligatoria
Antes de cerrar una fase:
- Ejecuta lint, comprobación de tipos, pruebas pertinentes y build.
- Añade o actualiza pruebas para la lógica nueva.
- Resume archivos modificados, decisiones, comandos ejecutados, resultados y limitaciones.
- Si una prueba falla, informa el fallo; no lo ocultes ni declares éxito.

## Documentación
Actualiza README y documentación técnica cuando cambien instalación, variables de entorno, esquema, permisos o flujos de negocio.
