# Reporte: Cola 01, base y cálculo de dinero

**Estado:** terminada. **Revisión de la cola anterior:** no aplica, es la primera.

## Qué se hizo
- Workspaces según `docs/architecture.md`, TypeScript estricto y los scripts `check`, `test`, `lint`, `typecheck`, `dev` y `demo` (más `build`, `start` y `test:browser`).
- **Viabilidad: funciona.** Hono + PGlite con RLS corre dentro del navegador y el mismo handler corre en Node.
- `packages/domain`: dinero, cantidades, unidades, descuento, margen, impuestos, depósito, vigencia y máquina de estados.
- Regla de lint propia para las dependencias entre paquetes y para los imports de Node.
- CI (Node 22 y 24, solo lectura, acciones fijadas por commit), README, `SECURITY.md`, `LICENSE` y `.env.example`.

## Criterios de aceptación
| Criterio | Cómo se comprobó |
|---|---|
| Clon limpio y sin `.env`: `npm ci && npm run check` | Clon aparte, código de salida 0. También en GitHub Actions con Node 22 y 24 |
| Viabilidad en navegador y en Node | `e2e/browser-backend.spec.ts` (sobre la versión de producción) y `tests/backend-check.test.ts` (en proceso y por HTTP) |
| El import prohibido hace fallar el lint | `npm run lint` con `node:fs` en `packages/api` termina en error; 23 casos en `tests/lint-boundaries.test.ts` |
| `npm run check` en verde | 175 tests de Vitest y 2 de Playwright |

Los casos pedidos tienen test: medio exacto, cantidades enormes, cero, negativos, descuento mayor que el subtotal, varios impuestos, línea sin precio y las 36 combinaciones de estado y evento.

## Qué falló y cómo se arregló
- **Al recargar la página se perdían los datos.** PGlite no guarda en IndexedDB al confirmar una transacción. Se arregló en `packages/db/src/pglite.ts` y tiene test.
- **PGlite entra como superusuario y se salta RLS.** Cada transacción de empresa cambia antes a un rol restringido.

## Decisiones tomadas (en `docs/decisions.md`, 10 a 16)
- Los impuestos se calculan sobre el subtotal ya con descuento y no se acumulan entre sí.
- Un descuento mayor que el subtotal se limita y bloquea el envío. Un depósito fijo mayor que el total solo se limita.
- El margen es sobre el precio, no sobre el costo.
- La cotización vale hasta el final de su último día, en la zona horaria de la empresa.

## Qué queda
- **Para la cola 02:** la tabla `customer` y sus dos rutas son lo mínimo para probar la viabilidad. No hay sesión, así que el servidor de Node responde 401 en todo menos `/api/health`. Se puede reescribir la migración `0001`, porque nada está desplegado.
- **Para la cola 03:** la página actual es provisional y solo está en inglés.
- `packages/ai` y `packages/adapters` están vacíos a propósito.

## Para decidir (Johnny; no bloquea)
1. **Una cotización vencida o rechazada no se puede revisar**, porque el diagrama de `docs/architecture.md` no lo permite. Con lo planeado, habría que duplicarla.
2. **Los impuestos se aplican a toda la cotización.** No se puede cobrar impuesto a los materiales y dejar la mano de obra exenta.

## Avisos
- El repo en GitHub se llama `cotizador`; el proyecto y los paquetes se llaman `ai-quotes`.
- El reporte privado de vulnerabilidades de GitHub está desactivado. `SECURITY.md` pide abrir un issue sin detalles.
- La compilación muestra avisos de `eval` que vienen de PGlite, no de nuestro código.
- La instalación automática del navegador en una máquina que no lo tiene no se ejecutó aquí; solo se comprobó que detecta que falta. El CI lo instala en un paso aparte.
- pglite.dev, hono.dev y postgresql.org están bloqueados en este entorno. Se leyó la misma documentación en los repositorios oficiales de GitHub.

## Dependencias nuevas
Todas tienen versiones recientes publicadas y `npm audit` no encontró vulnerabilidades.

| Paquete | Licencia | Por qué no a mano |
|---|---|---|
| `zod` | MIT | Validación exigida por `CLAUDE.md` |
| `hono`, `@hono/node-server` | MIT | Rutas con estándares web y su adaptador de Node |
| `@electric-sql/pglite` | Apache-2.0 | Postgres dentro del navegador |
| `vite` | MIT | Compila la app web |
| `vitest`, `eslint`, `typescript-eslint` | MIT | Tests y análisis exigidos por `CLAUDE.md` |
| `typescript`, `@playwright/test` | Apache-2.0 | Ídem. TypeScript en 6.0 porque `typescript-eslint` aún no admite la 7. Playwright fijado en 1.63.0, la versión con navegador en este entorno |
| `@types/node` | MIT | Tipos de Node |
