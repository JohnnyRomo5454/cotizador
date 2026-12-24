# Reporte: Cola 07, portafolio y auditoría final

**Estado:** terminada. **Revisión de la cola 06:** CORREGIR; un fallo medio y cinco leves, todos arreglados y con test (`trabajo/revisiones/cola-06.md`). **Veredicto final:** `trabajo/revisiones/final.md`.

## Lo que tienes que hacer
1. **Encender la demo:** en GitHub, **Settings → Pages → Source: GitHub Actions**; después **Actions → Publish demo → Run workflow** (rama `main`). Quedará en `https://johnnyromo5454.github.io/cotizador/`. Hasta entonces, el enlace del README no abre y «Publish demo» sale en rojo.
2. **Poner tu enlace de Upwork** donde dice `[UPWORK_LINK]`: `README.md`, `README.es.md` y `docs/portfolio.md`.
3. **Grabar el video** con el guion de `docs/portfolio.md`.

Cuando la demo abra, puedes borrar de los dos README la frase «Si esa página no abre…».

## Qué se hizo
- **README en inglés y en español:** problema, solución, qué hace y qué no, demo, capturas, cómo se adapta a un negocio, costo estimado de la IA con su fuente, y «Hire me».
- **`docs/evidence.md`:** cada promesa de los README con las pruebas que la sostienen.
- **`docs/portfolio.md`:** texto para Upwork y guion de un minuto.
- **Capturas nuevas,** también en español (`scripts/screenshots.ts`).
- **Auditoría** de seguridad, accesibilidad, rendimiento, idiomas y recorrido de punta a punta.
- **Arreglos:** una persona apagada puede volver con su mismo correo; los caracteres que la base no acepta se rechazan sin error interno; el ejemplo del recorrido ya da una cotización que se puede enviar y que aparece en el buzón; los títulos de la página del cliente siguen el orden correcto.
- **Documentación:** confirmadas en el repositorio oficial de OWASP las 600.000 iteraciones de las contraseñas, que estaban como `[VERIFICAR]`.

## Criterios de aceptación
| Criterio | Cómo se comprobó |
|---|---|
| `final.md` con veredicto y pendientes | Escrito |
| `npm run check` en verde, y las colas anteriores siguen funcionando | 909 tests de Vitest y 52 de Playwright, con los de las colas 01 a 06 |
| Cada promesa del README apunta a un test | `tests/readme.test.ts` |
| Ningún dato real en el repo | `tests/public-files.test.ts`; el historial se revisó a mano |

También: `npm run test:postgres` contra PostgreSQL 16, 151 tests en verde.

## Qué falló
- El test del recorrido de la cola 06 abría el correo de otra cotización y pasaba, aunque la del propio recorrido no se podía enviar. Ahora usa el ejemplo literal y sigue esa misma cotización.
- Al escribir el README, su test encontró que el tamaño de la petición a la IA estaba mal puesto (7,900 caracteres en vez de 7,800).

## Qué queda y avisos
- **Claude y Resend nunca se han usado de verdad.** Los costos de IA son una estimación sobre tokens supuestos.
- **[VERIFICAR]** la página de Resend sobre claves de idempotencia, y que GitHub Pages comprima el motor de base de datos de la demo.
- No se pudieron comprobar las firmas de los paquetes de npm: la red de aquí lo bloquea. `npm audit` da 0 avisos.
- Tu nombre aparece en la licencia y en los README, y tu usuario de GitHub en el enlace de la demo. No hay correo ni teléfono tuyo.
- Los límites conocidos están en `trabajo/revisiones/final.md`.

## Dependencias nuevas
Ninguna.

## Para decidir (Johnny; no bloquea)
1. **Revisar una cotización vencida o rechazada:** hoy hay que duplicarla.
2. **Impuestos por línea:** hoy se aplican a toda la cotización.
3. **Que un empleado cambie precios dentro de una cotización:** hoy puede, pero solo el dueño envía.

## Cambio después de la cola 07: el español
- La demo tiene los precios, trabajos y notas en español cuando el visitante elige español al entrar (`packages/db/src/demo-data-es.ts`). Si ya entró una vez, cambiar de idioma no borra lo suyo: con «Reiniciar demo» se cargan en el idioma nuevo.
- Se reescribieron los textos que sonaban a traducción («partida», «Vale hasta», «Dibuja tu nombre»).
- Un test comprueba que el asistente elige los mismos precios con los nombres en español y en inglés (`tests/demo-spanish.test.ts`).
- 921 tests y 53 de navegador en verde.
