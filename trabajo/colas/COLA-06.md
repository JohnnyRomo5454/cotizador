# Cola 06: Demo en vivo e instalación real

**Modelo:** Sonnet 5.6 · **Esfuerzo:** Alto · **Siguiente:** `COLA-07`

## Objetivo
Publicar la demo en un enlace gratuito y dejar lista la instalación para un cliente.

## Antes de empezar
1. Lee `CLAUDE.md` y sigue «Al empezar».
2. Revisa la **cola 05** como dice `CLAUDE.md` y escribe `trabajo/revisiones/cola-05.md`.

## Qué hay que construir
- Versión estática para GitHub Pages: backend en el navegador, datos de ejemplo, botón «reiniciar demo», recorrido guiado de 5 pasos y aviso claro de que es demo.
- Workflow de Actions que publica la demo. Lo único manual para Johnny es activar Pages (Settings → Pages → Source: GitHub Actions); explícalo en el reporte.
- `apps/server`: Node + Postgres, Dockerfile, migraciones, cabeceras de seguridad, límites, copias de seguridad documentadas.
- Adaptadores reales de correo y archivos, probados con fixtures.

## Casos que deben tener test
Además de los normales:
- La demo funciona desde una subruta (`/cotizador/`), recargando en cualquier pantalla.
- Primera visita en un celular lento: medir peso y tiempo de carga, con un límite comprobado en CI.
- Navegador sin almacenamiento disponible o con datos de una versión anterior.
- El servidor no arranca si falta una variable y dice cuál.

## Fuera de alcance
Contratar servicios o crear cuentas.

## Criterios de aceptación
- La versión estática se prueba servida localmente desde la subruta.
- El test de integración del servidor pasa contra Postgres en CI.
- `npm run check` en verde y lo de las colas anteriores sigue funcionando.

## Cierre
Sigue «Al terminar» de `CLAUDE.md`. Responde con 5 líneas en español: qué se hizo, veredicto de la revisión, qué quedó pendiente, en qué rama está y cuál sigue.
