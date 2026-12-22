# Cola 02: Datos, lista de precios y API

**Modelo:** Opus 5.6 · **Esfuerzo:** Alto · **Siguiente:** `COLA-03`

## Objetivo
Guardar empresas, clientes, precios y cotizaciones de forma segura.

## Antes de empezar
1. Lee `CLAUDE.md` y sigue «Al empezar».
2. Revisa la **cola 01** como dice `CLAUDE.md` y escribe `trabajo/revisiones/cola-01.md`.

## Qué hay que construir
- `packages/db`: migraciones y repositorios de todas las tablas, con `tenant_id` y RLS.
- `packages/api`: sesión simple (dueño y empleado; en la demo, entrar con un botón), permisos, límites y errores claros.
- Clientes y lista de precios: crear, editar, archivar, buscar e **importar CSV** con vista previa de errores.
- Cotizaciones: borrador, líneas, versiones, número correlativo por empresa, duplicar, historial de eventos.
- Datos de ejemplo: una empresa inventada de renovación con unas 60 partidas y 12 cotizaciones en distintos estados.

## Casos que deben tener test
Además de los normales:
- Una empresa no puede leer ni cambiar nada de otra, probando cada tabla y cada ruta.
- Dos ediciones a la vez no se pisan en silencio; dos cotizaciones creadas a la vez no repiten número.
- Cambiar un precio de la lista no altera cotizaciones ya creadas.
- CSV con columnas faltantes, precios mal escritos, acentos, duplicados y celdas que empiezan con `=`.

## Fuera de alcance
Pantallas, IA y enlaces públicos.

## Criterios de aceptación
- Toda ruta valida la entrada con Zod y tiene test de permiso.
- La misma batería de repositorios pasa en PGlite.
- `npm run check` en verde y lo de las colas anteriores sigue funcionando.

## Cierre
Sigue «Al terminar» de `CLAUDE.md`. Responde con 5 líneas en español: qué se hizo, veredicto de la revisión, qué quedó pendiente, en qué rama está y cuál sigue.
