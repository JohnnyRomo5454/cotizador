# Revisión de la cola 03

**Veredicto: CORREGIR.** Cinco fallos (dos medios y tres bajos), arreglados en la cola 04, cada uno con su test.

`npm run check` estaba en verde (20 pruebas de navegador) y la demo abría bien.

## Fallos

### 1. Un CSV guardado por Excel perdía los acentos (media)
- **Cómo se reproduce:** guardar la lista desde Excel como «CSV» (codificación Windows) con «Instalación de baño» e importarla. La app leía «Instalaci�n de ba�o» y marcaba la fila con error, así que una lista en español no se podía importar tal como la guarda Excel.
- **Arreglo:** un archivo que no es UTF-8 válido se lee con la codificación de Windows (`apps/web/src/text-file.ts`).
- **Test:** «reads a file saved by Excel in the old Windows encoding» en `e2e/import.spec.ts`.

### 2. Se podía importar algo distinto de la vista previa (media)
- **Cómo se reproduce:** pulsar «Preview» y cambiar el texto antes de que llegue la respuesta. Aparecía la vista previa del texto viejo, y «Import» importaba el nuevo sin haberlo mostrado.
- **Arreglo:** la respuesta se descarta si el texto ya no es el mismo.
- **Test:** «never shows a preview of text that is no longer in the box».

### 3. Elegir otra vez el mismo archivo, ya corregido, no hacía nada (baja)
- **Arreglo:** el campo se vacía después de leer. Además, un archivo que no se puede leer ahora muestra un aviso en vez de fallar en silencio.
- **Test:** «reads the same file again once it was corrected».

### 4. La lista de problemas mostraba cinco y callaba el resto (baja)
- **Cómo se reproduce:** siete líneas sin precio. El aviso mostraba cinco, como si fueran todas.
- **Arreglo:** dice cuántas faltan («And 2 more.»).
- **Test:** «says when the list of problems or the preview is not complete».

### 5. La vista previa del cliente omitía una línea sin avisar (baja)
- **Cómo se reproduce:** escribir «12 or so» en una cantidad y abrir la vista previa: salían tres partidas de cuatro.
- **Arreglo:** la vista previa avisa que puede faltarle algo.
- **Test:** el mismo del fallo 4.

## Casos probados
| Caso | Resultado |
|---|---|
| CSV en español con codificación de Windows | **Fallo 1** |
| Cambiar el CSV mientras carga la vista previa | **Fallo 2** |
| Mismo archivo elegido dos veces | **Fallo 3** |
| Siete líneas sin precio | **Fallo 4** |
| Vista previa con una cantidad ilegible | **Fallo 5** |
| Doble clic en «Create quote» | Bien: crea una sola |
| Cambiar el título y volver enseguida a la lista | Bien: se guarda y la lista muestra el nuevo |
| Empleado que escribe un precio como `12,50` | Bien: se guarda y el total cambia |
| Foto que no es una imagen | Bien: avisa y no la sube |
| Dos fotos a la vez desde otra pestaña | Bien: quedan las dos |

## Observaciones (no son fallos de esa cola)
- La API guarda las fotos como llegan. La app las vuelve a dibujar y así pierden la ubicación, pero una subida directa la conserva. Se arregla en la cola 04, que lo pide.
