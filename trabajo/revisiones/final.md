# Auditoría final

**Veredicto: listo para enseñarlo en el portafolio en cuanto enciendas GitHub Pages y pongas tu enlace de Upwork. No está listo para un negocio real sin una prueba previa** con sus cuentas de IA y de correo: esos dos servicios nunca se han usado de verdad.

## Qué se revisó

| Área | Cómo | Resultado |
|---|---|---|
| Aislamiento entre empresas | Lectura de las migraciones y de las rutas; las pruebas de aislamiento en PGlite y en PostgreSQL 16 con un usuario sin privilegios | Sin fallos |
| Enlaces públicos | Lectura del código y pruebas con enlaces adivinados, alterados, vencidos, apagados y de otra empresa | Sin fallos |
| Entradas raras | Caracteres NUL, textos enormes, rutas y cabeceras malformadas | Tres fallos leves, arreglados (cola 06, hallazgos 2 y 3) |
| Dependencias | `npm audit`: 0 avisos. Licencias de las que se publican: MIT, Apache-2.0, ISC y Unlicense | Bien. No se pudieron comprobar las firmas de npm: la red de aquí bloquea ese servicio |
| Secretos en el historial | Todos los commits, buscando llaves, `.env` y correos | Ninguno |
| Datos reales | Correos, teléfonos, llaves y datos ocultos en las imágenes, ahora con un test (`tests/public-files.test.ts`) | Ninguno. Tu nombre sale en la licencia y en los README; tu usuario de GitHub, en el enlace de la demo |
| Accesibilidad | axe con WCAG 2.2 A y AA en las pantallas de la app, el recorrido y la página del cliente; teclado; 320 y 390 px de ancho | Un fallo leve, arreglado (títulos). No se probó con un lector de pantalla real |
| Rendimiento | Celular lento simulado; 5.000 cotizaciones por empresa en PostgreSQL | Primera pantalla 152 kB en unos 2 s; lista para usar 6,2 MB en unos 37 s; consultas por debajo de 35 ms |
| Idiomas | El recorrido en los dos; la página del cliente y el PDF en el idioma de la cotización | Bien |
| Recorrido de quien no sabe nada | Seguir la demo al pie de la letra, sin conocerla | Dos fallos, arreglados (cola 06, hallazgos 4 y 5) |

Cada arreglo tiene su test. El detalle está en `trabajo/revisiones/cola-06.md`.

## README y pruebas
- Las 22 promesas de los README están en `docs/evidence.md` con sus pruebas. `tests/readme.test.ts` falla si falta una, si una prueba deja de existir o si los dos idiomas no llevan los mismos puntos en el mismo orden.
- Ese test comprueba que las pruebas existen, no que demuestren la frase: eso lo revisé por sus títulos y leyendo el código de las dudosas.
- Los costos de IA se calculan con el mismo código que anota el gasto en la app, sobre tokens **supuestos**. Nadie ha medido una llamada real.

## Qué queda pendiente

**Tuyo:**
1. Encender GitHub Pages: Settings → Pages → Source: GitHub Actions; luego Actions → Publish demo → Run workflow. Hasta entonces el enlace de la demo del README no abre (lo dice ahí mismo) y ese flujo sale en rojo.
2. Cambiar `[UPWORK_LINK]` en `README.md`, `README.es.md` y `docs/portfolio.md`.
3. Grabar el video, con el guion de `docs/portfolio.md`.

**Antes de un cliente real:**
- Probar Claude y Resend con sus cuentas, y medir con trabajos suyos qué modelo acierta. Los 59 de 61 casos son del asistente de reglas de la demo, no de una IA.
- `[VERIFICAR]` cuánto tiempo recuerda Resend las claves que evitan un correo repetido: su página está bloqueada desde aquí.

**Límites conocidos, sin arreglar:**
- Al contratista no le llega un correo cuando el cliente acepta o pregunta. Tiene que entrar a la app.
- Sin segundo factor ni recuperación de contraseña por correo.
- Quien insista con contraseñas malas puede dejar a una persona sin entrar durante unos minutos.
- Los límites de intentos se cuentan en la memoria de cada proceso y se pierden al reiniciar.
- La primera visita a la demo pesa unos 6 MB. `[VERIFICAR]` que GitHub Pages comprima el motor de base de datos; sin eso serían unos 17 MB.
- La lista de precios de la demo está en inglés también para quien la mira en español, y las cotizaciones de ejemplo que recibe el «cliente» también.
- Sin las cabeceras de seguridad de una instalación real: GitHub Pages no permite ponerlas.

**Por decidir (Johnny):** revisar cotizaciones vencidas o rechazadas, impuestos por línea, y si un empleado puede cambiar precios dentro de una cotización.
