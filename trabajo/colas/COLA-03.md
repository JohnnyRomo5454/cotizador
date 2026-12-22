# Cola 03: App del contratista

**Modelo:** Sonnet 5.6 · **Esfuerzo:** Alto · **Siguiente:** `COLA-04`

## Objetivo
Las pantallas que usa el contratista, pensadas primero para celular.

## Antes de empezar
1. Lee `CLAUDE.md` y sigue «Al empezar».
2. Revisa la **cola 02** como dice `CLAUDE.md` y escribe `trabajo/revisiones/cola-02.md`.

## Qué hay que construir
- `apps/web` con React y Vite: entrada de demo, inicio (borradores, enviadas, aceptadas, montos), clientes, lista de precios e importar CSV, editor de cotización y ajustes (logo, impuestos, vigencia, idioma).
- Editor: agregar partidas buscando, cambiar cantidades, ver totales al instante, notas, fotos y vista previa como cliente.
- Inglés y español, claro y oscuro, estados de carga, vacío y error. Usa la skill de diseño si está disponible: tiene que verse como un producto real.

## Casos que deben tener test
Además de los normales:
- Playwright en 390 px y 1280 px: crear una cotización de principio a fin.
- Sin desbordes horizontales ni errores en consola; uso con teclado y contraste AA.
- Recargar a mitad de un borrador no pierde lo escrito.
- Nombres muy largos, 200 líneas y montos de siete cifras.

## Fuera de alcance
IA, envío al cliente y PDF.

## Criterios de aceptación
- `npm run dev` abre la app funcionando sin llaves.
- Capturas reales de las pantallas principales guardadas en `docs/images/`.
- `npm run check` en verde y lo de las colas anteriores sigue funcionando.

## Cierre
Sigue «Al terminar» de `CLAUDE.md`. Responde con 5 líneas en español: qué se hizo, veredicto de la revisión, qué quedó pendiente, en qué rama está y cuál sigue.
