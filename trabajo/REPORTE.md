# Reporte: Cola 06, demo publicable e instalación real

**Estado:** terminada, con un paso manual tuyo para que la demo quede en línea. **Revisión de la cola 05:** CORREGIR; un fallo leve en la revisión y uno grave encontrado al final, ambos arreglados y con test (`trabajo/revisiones/cola-05.md`).

## Lo único que tienes que hacer
1. En GitHub: **Settings → Pages → Source: GitHub Actions**.
2. Para publicarla en ese momento: **Actions → Publish demo → Run workflow** (rama `main`). Si no, se publica sola con el siguiente push a `main`.

Quedará en `https://johnnyromo5454.github.io/cotizador/`. **Mientras Pages esté apagado, el flujo «Publish demo» saldrá en rojo;** es lo esperado.

## Qué se hizo
- **Demo publicable:** aviso de demo, botón «Reiniciar demo», recorrido guiado de 5 pasos, y avisos cuando el navegador no puede guardar o no puede abrir sus datos.
- **Instalación real (`apps/server`):** PostgreSQL, entrada con correo y contraseña, comando para crear la empresa y las personas, archivos en disco, correo por Resend, cabeceras de seguridad, límites, y la misma app web servida por el servidor.
- **Docker:** `Dockerfile`, `compose.yaml` y la guía `docs/install.md` con copias de seguridad y restauración.
- **GitHub Actions:** pruebas contra PostgreSQL, construcción y arranque de la imagen, y publicación de la demo solo si CI pasó.
- **Base de datos:** migración `0005_sign_in`. Una versión vieja se niega a abrir datos de una más nueva.

## Criterios de aceptación
| Criterio | Cómo se comprobó |
|---|---|
| Demo probada desde una subruta | `e2e/published.spec.ts` la sirve en `/ai-quotes/`, recorre y recarga cada pantalla y baja el PDF |
| Integración del servidor contra Postgres en CI | `npm run test:postgres`, 151 tests; job `postgres` de `ci.yml` |
| `npm run check` en verde | 864 tests de Vitest y 52 de Playwright; incluyen los de las colas 01 a 05 |

| Caso pedido | Test |
|---|---|
| Celular lento: peso y tiempo con límite | `e2e/published.spec.ts`. Medido aquí: primera pantalla 152 kB en 1,8 s; lista para usar 6,2 MB en 38 s. Límites: 200 kB / 6 s y 7 MB / 75 s |
| Sin almacenamiento; datos de versión anterior o más nueva | `e2e/demo.spec.ts` |
| Falta una variable | `tests/backend-check.test.ts`; también a mano con `npm start` |
| Instalación real en el navegador, sin restos de demo | `e2e/install.spec.ts` |

Además, aquí a mano: levanté `compose.yaml` completo, creé la empresa, hice una copia, borré todo y la restauré con los comandos de la guía; volvieron el acceso y el logo.

## Qué falló y cómo se arregló
- **La demo no arrancaba para nadie durante una hora al día** en las semanas posteriores a un cambio de horario. Lo destapó la verificación final, que cruzó esa hora. Venía de colas anteriores.
- **Si la demo no podía preparar su base de datos, se quedaba «preparando» para siempre** y reintentaba sin parar. Lo encontró el test de datos de una versión más nueva. Ahora muestra el error y ofrece reiniciar.

## Qué queda y avisos
- **Resend y Claude nunca se han probado contra el servicio real.** Los ejemplos de Resend están escritos a partir de su SDK oficial (6.51.0), no grabados. Antes de un cliente, hay que mandarse una cotización de prueba.
- **[VERIFICAR]** las 600.000 iteraciones que recomienda OWASP y la página de claves de idempotencia de Resend: solo las vi en resultados de búsqueda, no pude abrirlas.
- **[VERIFICAR]** que GitHub Pages comprima el motor de base de datos. La prueba de celular lento supone que sí; sin compresión serían unos 17 MB la primera vez.
- **La demo pesa** (6 MB la primera visita) porque lleva PostgreSQL dentro del navegador.
- La prueba de celular lento limita la red de todo, pero el procesador solo el de la página, no el del motor de datos.
- La entrada real es solo correo y contraseña: sin segundo factor ni recuperación por correo.
- El límite de intentos se cuenta por proceso y se pierde al reiniciar.
- Cuando la demo esté en línea, conviene poner el enlace en el README (cola 07).
- Cambié dos tests de la base de datos para que valgan también en PostgreSQL real (alteración de datos y doble aceptación a la vez); comprueban lo mismo.

## Dependencias nuevas
| Paquete | Licencia | Mantiene | Por qué no a mano |
|---|---|---|---|
| `pg` 8.23.1 | MIT | node-postgres (brianc) | El protocolo de PostgreSQL no se escribe a mano |
| `@types/pg` (desarrollo) | MIT | DefinitelyTyped | Sus tipos |

## Para decidir (Johnny; no bloquea)
1. **Revisar una cotización vencida o rechazada:** hoy no se permite; hay que duplicarla.
2. **Impuestos por línea:** hoy se aplican a toda la cotización.
3. **Que un empleado cambie precios dentro de una cotización:** hoy puede, pero solo el dueño envía.
