# Revisión de la cola 05

**Veredicto: CORREGIR** (un fallo leve, corregido en esta misma cola, con test).

## Qué se miró
- El diff `960ba0f..0944bf5` y `trabajo/REPORTE.md` de la cola 05.
- `npm run check`: en verde antes de tocar nada (43 pruebas de navegador).
- La demo compilada, en tamaño de teléfono: entrar como dueño, buzón, abrir el enlace de un cliente, pasar a un enlace falso y volver sin recargar, abrir el enlace en otro navegador. Sin errores en la consola.

## Casos que la cola 05 no probó

| Caso | Resultado |
|---|---|
| El dueño de otra empresa crea o apaga enlaces, lee o responde preguntas, baja el PDF o envía | 404 en las siete rutas |
| Pregunta número 21 | 422 con mensaje claro |
| Dos preguntas de la misma versión, dos respuestas | Salen los dos correos |
| Dos respuestas distintas a la vez | Gana una; la otra recibe 409; un solo correo |
| El servicio de correo falla cinco veces | Queda como `failed` y no se reintenta |
| Doble envío simultáneo de la versión 2; aceptar con el enlace de la 1 | Un correo; el enlace viejo dice que hay versión nueva |
| Nombre invisible (espacios, caracteres de ancho cero, saltos de línea, NUL) | 400 y la cotización sigue abierta |
| Aceptar el último día a las 22:59 de la empresa, y al día siguiente a las 2:01 | Se acepta; se rechaza |
| Palabras de 200 caracteres sin espacios en todos los campos del PDF | Nada se sale de la página ni se encima |
| Correos de recordatorio y respuesta en español | Correctos |

Los de la API quedaron en `packages/api/test/public.test.ts`.

## Hallazgos

| # | Gravedad | Cómo se reproduce | Qué pasaba | Arreglo |
|---|---|---|---|---|
| 1 | Baja | El cliente envía una pregunta, la respuesta del servidor se pierde, corrige el texto y la reenvía | La página reusaba el id, el backend la daba por repetida y decía «enviada», pero guardaba el texto viejo | El id se conserva solo si el texto es el mismo (`apps/web/src/ui/outgoing.ts`, `apps/web/test/outgoing.test.ts`) |

Visto en el código. No se puede provocar en la demo (no hay red); con el servidor real sí.

## Queda anotado (se atiende en la cola 06)
- La página del cliente dice siempre «Demo… el enlace solo funciona en este navegador», también en una instalación real.
- El servidor cuenta los intentos fallidos por dirección: detrás de un proxy, sin `CLIENT_ADDRESS_HEADER`, todos comparten una.
