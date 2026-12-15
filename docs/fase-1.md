# CaféTrack · Informe de la fase 1

Verificación del 14 de diciembre de 2026 en Windows con Node.js 24.24.0 y pnpm 11.25.0. Las comprobaciones cubren la base local de la aplicación. La fase 2 queda pendiente de aprobación.

## Archivos

| Área | Archivos creados |
| --- | --- |
| Dependencias y entorno | `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.env.example`, `.gitignore` |
| Configuración | `next.config.ts`, `tsconfig.json`, `postcss.config.mjs`, `eslint.config.mjs`, `vitest.config.ts`, `playwright.config.ts` |
| Portada | `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`, `src/app/icon.svg`, `src/components/about.tsx`, `public/finca.png` |
| Supabase | `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/config.ts` |
| Pruebas | `tests/unit/supabase.test.ts`, `tests/e2e/home.spec.ts` |
| Documentación | `docs/ilustracion.md`, `docs/fase-1.md` |

Se actualizaron [README.md](../README.md), [REQUISITOS.md](../REQUISITOS.md) y [PLAN.md](../PLAN.md). Se conservaron los contenidos originales de `DATABASE.md` y `AGENTS.md`. Las salidas de instalación y compilación, los tipos generados, los resultados y las capturas de prueba están excluidos del control de versiones.

## Dependencias directas instaladas

La comparación entre las 24 versiones declaradas y los manifiestos instalados encontró cero diferencias. El proyecto usa nueve dependencias de aplicación y quince de desarrollo.

| Grupo | Paquetes y versiones |
| --- | --- |
| Aplicación | `next@16.5.1`, `react@19.3.1`, `react-dom@19.3.1` |
| Supabase | `@supabase/ssr@0.12.7`, `@supabase/supabase-js@2.120.0`, `server-only@0.0.1` |
| Recursos | `lucide-react@1.91.0`, `@fontsource-variable/dm-sans@5.3.1`, `@fontsource-variable/source-serif-4@5.3.2` |
| Tipado | `typescript@6.0.3`, `@types/node@24.19.5`, `@types/react@19.3.4`, `@types/react-dom@19.3.0` |
| Estilos | `tailwindcss@4.3.5`, `@tailwindcss/postcss@4.3.5`, `postcss@8.5.35` |
| Análisis estático | `eslint@10.17.0`, `@eslint/js@10.0.1`, `@next/eslint-plugin-next@16.5.1`, `typescript-eslint@8.76.0`, `eslint-plugin-react-hooks@7.1.1` |
| Pruebas | `vitest@5.1.2`, `vite@8.4.3`, `@playwright/test@1.66.0` |

## Comandos y resultados finales

| Comando o comprobación | Resultado |
| --- | --- |
| `node --version` y `pnpm --version` | 24.24.0 y 11.25.0 |
| `pnpm install --strict-peer-dependencies` | Resolución inicial de 312 paquetes, 232 incorporados en Windows. Se generó el archivo de bloqueo. |
| `pnpm list --depth 0` y `pnpm list --depth Infinity --json` | 24 dependencias directas. La revisión del árbol informado por pnpm no encontró dependencias obligatorias ausentes o inválidas. |
| `pnpm install --frozen-lockfile --strict-peer-dependencies` | Correcto en el proyecto y en una carpeta limpia con los tres archivos de dependencias. Se reutilizaron 232 paquetes del almacén local. El bloqueo y la configuración se conservaron. |
| `pnpm lint` | ESLint finalizó con cero errores y advertencias. |
| `pnpm typecheck` | Next.js generó los tipos de rutas y TypeScript terminó sin errores. |
| `pnpm test` | 12 de 12 pruebas unitarias aprobadas. |
| `$env:PLAYWRIGHT_CHANNEL = "msedge"` y `pnpm test:e2e` | 9 de 9 pruebas aprobadas en 13,9 segundos, con tres tamaños de ventana en Edge sin interfaz gráfica. |
| `pnpm build` | Compilación de producción correcta. Next.js generó la portada, la página de recurso inexistente y el icono. |
| `pnpm audit` | Sin vulnerabilidades conocidas en la consulta realizada. |
| `next start --hostname 127.0.0.1 --port 3211` mediante la CLI local y Playwright | HTTP 200, fuentes e imágenes cargadas y sin desbordamiento horizontal en 320, 375, 820, 1024 y 1440 px. Los servidores temporales se cerraron. |

SHA-256 de `pnpm-lock.yaml` tras la instalación inicial y las verificaciones posteriores

```text
8BCA83304E7B16AB95D6DC6C38FA422169C8582BB0908E26AF1D65CD50A90191
```

## Incidencias y límites

- El entorno aislado bloqueó el índice local de pnpm y el lanzamiento de Edge. Se repitieron las operaciones con acceso autorizado. Un reintento encontró ocupado el puerto 3210. Tras cerrar la instancia anterior, se completaron dos ejecuciones de Playwright con nueve pruebas aprobadas cada una. Node emitió un aviso sobre las variables de color de la consola.
- pnpm agregó inicialmente 13 excepciones de antigüedad para paquetes recientes. Se retiraron y se activó la revisión estricta de antigüedad. La reinstalación limpia usó la caché local y el bloqueo congelado. No se forzaron incompatibilidades.
- `pnpm exec tsc --noEmit` detectó dos accesos de prueba a una propiedad protegida. Una comprobación posterior de identidad de clase también falló en Vitest. Las pruebas finales verifican el comportamiento público del SDK y el aislamiento por petición. El modo de módulos ESM resolvió el aviso inicial de Vite.
- Next.js agregó bloques automáticos a `AGENTS.md`. Se restauró el documento y se desactivó su generación automática en `next.config.ts`.
- Se verificaron cuatro configuraciones antes de compilar con Node.js. Se aceptaron variables ausentes y valores publicables ficticios. Se rechazaron un par incompleto y una clave ficticia no publicable sin revelar su valor. Una búsqueda de patrones de secretos y de los valores de prueba en 11 recursos estáticos de producción no encontró coincidencias.
- La configuración de Supabase se probó localmente sin acceder a un proyecto real. No se ejecutaron migraciones, autenticación ni pruebas de RLS. Las ventanas simuladas de Edge no cubren otros motores de navegador o dispositivos físicos.
