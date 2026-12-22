# Cola 05: Enlace del cliente, aceptación y PDF

**Modelo:** Opus 5.6 · **Esfuerzo:** Alto · **Siguiente:** `COLA-06`

## Objetivo
El cliente recibe la cotización, la entiende, la acepta o la rechaza.

## Antes de empezar
1. Lee `CLAUDE.md` y sigue «Al empezar».
2. Revisa la **cola 04** como dice `CLAUDE.md` y escribe `trabajo/revisiones/cola-04.md`.

## Qué hay que construir
- Página pública con enlace de token largo, con vencimiento y revocable. Sin crear cuenta.
- Aceptar (nombre escrito o dibujado), rechazar con motivo y hacer una pregunta. Partidas opcionales que el cliente puede marcar, recalculadas por el servidor.
- Versiones congeladas con huella (hash), registro de aceptación y evento `quote.accepted`.
- PDF de la versión exacta, con logo, en el idioma de la cotización. Debe generarse igual en navegador y en servidor.
- Correo como puerto, con buzón falso visible en la demo; recordatorios y vencimiento con reloj inyectado.

## Casos que deben tener test
Además de los normales:
- Doble clic en aceptar; aceptar y rechazar a la vez; aceptar una versión vieja, vencida o revocada.
- Token adivinado, de otra empresa o con fuerza bruta (límite de intentos).
- El cliente manipula el total o marca una partida que no existe.
- PDF de varias páginas, con acentos y texto largo: conviértelo a imagen y míralo.
- La página pública no expone costos internos, margen ni notas privadas.

## Fuera de alcance
Pagos y facturas.

## Criterios de aceptación
- El recorrido completo (dictar → revisar → enviar → aceptar → PDF) pasa en Playwright.
- El PDF y la pantalla muestran exactamente los mismos totales.
- `npm run check` en verde y lo de las colas anteriores sigue funcionando.

## Cierre
Sigue «Al terminar» de `CLAUDE.md`. Responde con 5 líneas en español: qué se hizo, veredicto de la revisión, qué quedó pendiente, en qué rama está y cuál sigue.
