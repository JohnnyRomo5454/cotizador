# Revisión de la cola 04

**Veredicto: CORREGIR** (corregido en esta misma cola, con un test por arreglo).

## Qué se miró
- El diff `d3e8818..960ba0f` y `trabajo/REPORTE.md` de la cola 04.
- `npm run check`: en verde antes de tocar nada (33 pruebas de navegador).
- La demo abierta en tamaño de teléfono, como empleado: doble clic en «Prepare a draft», cambiar una cantidad y salir de la pantalla al instante, volver. Un solo borrador, ningún costo a la vista, el cambio no se pierde y ningún error en la consola.
- 44 textos que la cola 04 no probó, en inglés y español: pulgadas, rangos, varias habitaciones, unidades raras, trabajo cancelado, números negativos y decimales, y textos de 5.000 caracteres hechos para que el lector se atasque.

## Hallazgos

| # | Gravedad | Cómo se reproduce | Qué pasaba | Arreglo |
|---|---|---|---|---|
| 1 | Alta | «Two bedrooms, 12x15 and 10x10. Install carpet.» | Ponía 2 × 12 × 15 = 360 pies², sin pedir confirmación. Son 280. Rompe la regla 3 | Con más de una medida en la frase, la demo pregunta. Además, el control común a todos los modelos marca para confirmar un «2 ×» cuando el texto da más de un tamaño |
| 2 | Alta | «Bedroom 12x15 and office 10x10. Install carpet in both.» | Usaba solo la primera habitación (180), sin aviso | El mismo arreglo |
| 3 | Media | «Install 3 or 4 recessed lights», «3-4», «between 3 and 4», «de 3 a 4» | Ponía 3 como si fuera un dato | Los extremos de un rango no cuentan como cantidad dicha, para ningún modelo |
| 4 | Media | «No need to replace the toilet», «Never mind the toilet», «Ya no cambiar el inodoro» | Agregaba el trabajo que se acababa de descartar | Más formas de decir que no, en los dos idiomas |
| 5 | Baja | «Cuarto de 3,5 x 4 metros. Poner alfombra», con precio por pie² | Dejaba la cantidad vacía (bien) pero no preguntaba nada | Ahora pregunta la medida |

Tests: `packages/ai/test/demo-model.test.ts` y `packages/ai/test/proposal.test.ts`. Las evals siguen igual: 59 de 61 y ninguna cantidad inventada.

## Lo que aguantó
- Pies y pulgadas (`12'6"`), minutos, días, yardas y «0» o «1.5» enchufes: pregunta, no convierte ni inventa.
- Los textos de 5.000 caracteres se leen en menos de 0,2 segundos.

## Queda anotado
- «Install -5 outlets» se lee como 5. Nadie dicta eso; el contratista lo ve en la línea antes de enviar.
