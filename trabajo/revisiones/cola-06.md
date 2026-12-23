# Revisión de la cola 06

**Veredicto: CORREGIR** (un fallo medio y cinco leves, corregidos en la cola 07, cada uno con test).

## Qué se miró
- El diff `0944bf5..d43bd99` y el `trabajo/REPORTE.md` de la cola 06.
- `npm run check` sobre su código, antes de tocar nada: en verde, 52 pruebas de navegador. Celular lento: primera pantalla 152 kB en 1,9 s; lista para usar 6,2 MB en 37 s.
- `npm run test:postgres` contra un PostgreSQL 16 real: en verde, 151 tests.
- La demo compilada, con el recorrido completo en español a 390 px y en inglés a 320 px.
- El CI de `main`: en verde. «Publish demo» en rojo, porque GitHub Pages sigue apagado.

## Casos que la cola 06 no probó

| Caso | Resultado |
|---|---|
| Apagar a una persona y volver a crearla con el mismo correo | **Falla**: error crudo de base de datos (hallazgo 1) |
| Carácter NUL en el correo de entrada, en las búsquedas, en el id de un impuesto y en el nombre de una foto | **Falla**: error 500 (hallazgo 2) |
| Id de impuesto de 200.000 caracteres | **Falla**: se acepta (hallazgo 3) |
| Seguir el recorrido escribiendo, palabra por palabra, el ejemplo que propone | **Falla**: no se puede enviar (hallazgo 4) |
| Enviar la cotización del recorrido y buscarla en el buzón | **Falla**: no está (hallazgo 5) |
| Dos servidores que arrancan a la vez sobre una base vacía | Los dos arrancan |
| Apagar dos veces a la misma persona; su sesión abierta | Error claro la segunda vez; la sesión deja de valer |
| Dos empresas con el mismo correo de dueño | Se permite; al apagar pide decir la empresa con `--company` |
| Rutas `../`, `//evil`, `Host` malformado, `/backend-check.html`, porcentajes mal escritos | 404 o 400; nada se sirve |
| Sin sesión, en cualquier ruta privada | 401 |
| 5.000 cotizaciones y 5.000 clientes por empresa, dos empresas, en PostgreSQL | Lista, búsqueda, última página y resumen: menos de 35 ms cada una |

## Hallazgos

| # | Gravedad | Cómo se reproduce | Qué pasaba | Arreglo y test |
|---|---|---|---|---|
| 1 | Media | `turn-off --email X` y luego `add-user --email X` | «duplicate key…». Esa persona no podía volver nunca, y si era la única dueña, tampoco había otra salida que otro correo | `add-user` la reactiva con su mismo id, y con el nombre, el rol y la contraseña nuevos. `tests/setup.test.ts` |
| 2 | Baja | Mandar `\u0000` en esos campos; el de entrada no pide sesión | Error 500 en vez de 400. Sin fuga de datos: el mensaje y el log son genéricos | Se rechaza al validar. `packages/api/test/app.test.ts`, `packages/api/test/sign-in.test.ts` |
| 3 | Baja | Guardar un impuesto con un id enorme | No tenía límite propio, solo el del cuerpo de la petición | Límite de 100 caracteres. El mismo test de `app.test.ts` |
| 4 | Baja | Paso 3 del recorrido: «paint a 12x15 bedroom with 8 foot walls» | El asistente de la demo no entendía «8 foot walls» ni «paredes de 8 pies»: preguntaba la altura, el total quedaba en $0.00 y no se podía enviar | Lee la altura dicha así. `packages/ai/test/demo-model.test.ts` y el recorrido de `e2e/demo.spec.ts`, que ahora usa el texto literal y envía |
| 5 | Baja | Enviar esa cotización y pasar al paso 5 | Su clienta no tenía correo, así que el buzón solo enseñaba correos de otras cotizaciones | El borrador del recorrido es de alguien con correo. `e2e/demo.spec.ts` |
| 6 | Baja | Página del cliente, con lector de pantalla | Los títulos saltaban del nivel 1 al 3 (viene de la cola 05) | Nivel según dónde se muestre. La revisión de accesibilidad de todas las pruebas de navegador ahora mira también el orden de los títulos y WCAG 2.2 |

El recorrido de los hallazgos 4 y 5 tenía test, pero el test entraba al buzón sin enviar nada: abría el correo de otra cotización y pasaba.

## Queda anotado, sin arreglar
- Con `accept-encoding: gzip;q=0` el servidor responde igual con gzip. Ningún navegador lo pide.
