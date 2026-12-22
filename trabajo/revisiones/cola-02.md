# Revisión de la cola 02

**Veredicto: CORREGIR.** Tres fallos (uno medio y dos bajos), arreglados en la cola 03, cada uno con su test.

`npm run check` estaba en verde y la demo provisional abría bien.

## Fallos

### 1. Una cotización enviada no se encontraba por el nombre que muestra (media)
- **Cómo se reproduce:** enviar una cotización, cambiar el nombre del cliente y buscar el nombre anterior. La lista muestra ese nombre, pero la búsqueda no devuelve nada.
- **Arreglo:** al enviar, el nombre queda también en el texto de búsqueda de la versión (`packages/db/src/quotes.ts`).
- **Test:** «still finds a sent quote by the name it shows» en `packages/db/test/repository-suite.ts`.

### 2. Buscar `#2` no encontraba la cotización 2 (baja)
- **Arreglo:** la búsqueda ignora el `#` delante de un número.
- **Test:** «filters by status, customer, number and words».

### 3. Un CSV en español rechazaba `c/u`, `und` y `pz` (baja)
- **Cómo se reproduce:** vista previa de `partida;unidad;precio` con la unidad `c/u`: daba `unknown_unit`.
- **Arreglo:** son nombres de la unidad «each» (`packages/domain/src/price-import.ts`).
- **Test:** «reads the usual Spanish shorthands» en `packages/domain/test/price-import.test.ts`.

## Casos probados
| Caso | Resultado |
|---|---|
| Guardar dos veces el mismo borrador | Bien: la segunda se rechaza y no duplica líneas |
| Partida o cliente de otra empresa dentro de un borrador | Bien: «no existe» y no se escribe nada |
| Cliente renombrado después de enviar; búsqueda con `#`, `%`, `_` | **Fallos 1 y 2** |
| Revisar dos veces la misma versión | Bien: la segunda dice que hay una versión más nueva |
| Partida archivada en una cotización duplicada y vuelta a guardar | Bien: conserva precio y costo |
| CSV en español con `;`, coma decimal, BOM, `pie²`, `m²` y `c/u` | **Fallo 3**; lo demás bien |
| Página más allá del final | Bien: lista vacía y total correcto |
| Costo tan grande que no se puede calcular | Bien: error esperado y nada guardado |

## Observaciones (no son fallos de esta cola)
- Una cotización enviada que ya pasó su fecha sigue como «sent» hasta que algo la venza. El vencimiento es de la cola 05; la app de la cola 03 ya la señala por la fecha.
- Crear o duplicar dos veces (doble clic) crea dos cotizaciones. La app desactiva el botón mientras espera.
