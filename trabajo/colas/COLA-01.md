# Cola 01: Base y cálculo de dinero

**Modelo:** Opus 5.6 · **Esfuerzo:** Alto · **Siguiente:** `COLA-02`

## Objetivo
Dejar el repo armado, probar que la idea de correr el backend en el navegador funciona y construir el cálculo de precios.

## Antes de empezar
1. Lee `CLAUDE.md` y sigue «Al empezar».
2. No hay cola anterior: empieza directo.

## Qué hay que construir
- npm workspaces según `docs/architecture.md`, `tsconfig` estricto, scripts `check`, `test`, `lint`, `typecheck`, `dev`, `demo`.
- ESLint falla si se rompe la regla de dependencias o si `packages/api` importa `node:`.
- **Prueba de viabilidad primero:** una ruta Hono + PGlite con RLS corriendo dentro del navegador (Playwright) y el mismo handler en Node. Si no funciona, detente, documenta la alternativa en `docs/decisions.md` y avísalo EN MAYÚSCULAS.
- `packages/domain`: dinero en centavos, cantidades en milésimas, unidades (hora, unidad, pie², m², pie lineal, global), líneas, descuento, margen, varios impuestos configurables, depósito sugerido, vigencia, y la máquina de estados de la cotización.
- CI de GitHub Actions (Node 22 y 24) con permisos mínimos, README inicial en inglés, `SECURITY.md`, `.env.example` y nota de derechos reservados.

## Casos que deben tener test
Además de los normales:
- Redondeo en el medio exacto, cantidades muy grandes (sin perder precisión), cero, negativos rechazados.
- Descuento mayor que el subtotal; varios impuestos; línea sin precio.
- Cada transición de estado válida y cada inválida.

## Fuera de alcance
Base de datos completa, pantallas e IA.

## Criterios de aceptación
- En un clon limpio y sin `.env`: `npm ci && npm run check` en verde.
- La prueba de viabilidad corre en navegador y en Node.
- El import prohibido hace fallar el lint.
- `npm run check` en verde y lo de las colas anteriores sigue funcionando.

## Cierre
Sigue «Al terminar» de `CLAUDE.md`. Responde con 5 líneas en español: qué se hizo, veredicto de la revisión, qué quedó pendiente, en qué rama está y cuál sigue.
