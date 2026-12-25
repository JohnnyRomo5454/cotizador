# AI Quotes

[English](README.md) · **Español**

Cotizaciones para contratistas, desde el teléfono. Dices qué necesita el trabajo, un asistente arma el borrador con **tu propia lista de precios**, tú lo revisas y tu cliente lo acepta desde un enlace.

**[Demo en vivo](https://johnnyromo5454.github.io/cotizador/)** · funciona dentro de tu navegador, sin cuenta y sin costo. Para abrirla en tu computadora: [`npm run demo`](#cómo-usarlo).

| De las notas al borrador | Lo que falta se pregunta, no se adivina | El cliente abre el enlace y acepta |
|---|---|---|
| <img src="docs/images/assistant-phone-es.png" width="260" alt="Notas de un trabajo en una oficina, en un teléfono, con el botón que prepara el borrador"> | <img src="docs/images/draft-phone-es.png" width="260" alt="Líneas del borrador con su precio; las puertas no tienen cantidad y están marcadas por confirmar"> | <img src="docs/images/customer-phone-es.png" width="260" alt="La página que abre el cliente: una partida opcional marcada, el total, un nombre dibujado y el botón de aceptar"> |

![Editor de cotizaciones en una computadora, con las partidas a la izquierda y los totales y el margen a la derecha](docs/images/editor-desktop.png)

Capturas reales de la app. Las empresas, las personas y los precios son inventados.

## El problema

Un contratista ve el trabajo por la tarde y escribe la cotización por la noche, de memoria. Llega tarde, le falta una partida o lleva el precio del año pasado. Después nadie sabe a qué versión le dijo que sí el cliente.

Pedirle la cotización a un chatbot no lo arregla: inventa precios y medidas, y un número equivocado cuesta dinero de verdad.

## La solución

El asistente solo hace lo que un modelo de lenguaje hace bien: leer notas desordenadas y encontrar las partidas que corresponden en la lista de precios. Los precios salen de la lista, las sumas las hace el código, y lo que las notas no dicen se pregunta. El contratista aprueba cada cotización antes de que salga, y cada versión enviada se queda como estaba.

## Qué hace

Cada punto está cubierto por pruebas automáticas; [las evidencias](docs/evidence.md) las nombran una por una.

- **Arma borradores con notas o dictado.** Cada línea dice de qué palabras sale y cómo se calculó un área o un largo.
- **Tus precios, nunca los de la IA.** Los precios y los costos no se le mandan al modelo, y si escribe alguno se ignora.
- **Pregunta en vez de adivinar.** Una cantidad que las notas no dan, o algo que no está en tu lista, queda marcado y bloquea el envío.
- **Nada sale sin el dueño.** Ve exactamente lo que recibirá el cliente. Los empleados preparan cotizaciones, pero no las envían.
- **Pies o metros.** Un cuarto medido en metros sale en pies cuando el precio es por pie, con la cuenta a la vista.
- **Tu moneda.** Doce para elegir, como dólares canadienses, pesos mexicanos o euros. La cotización, el correo y el PDF dicen cuál es.
- **Dinero exacto.** Centavos enteros, con descuentos, varios impuestos y un anticipo sugerido, redondeados en un solo lugar.
- **El cliente responde desde su teléfono.** Sin cuenta: marca partidas opcionales, acepta con su nombre escrito o dibujado, rechaza con un motivo o hace una pregunta.
- **Lo enviado no cambia.** Un cambio crea una versión nueva, y la aceptación guarda la versión exacta, las partidas, el total, el nombre y la hora.
- **Lo que llega dos veces cuenta una.** Un doble clic o una petición repetida envía, acepta o rechaza una sola vez.
- **El mismo PDF para los dos.** Con tu logo y, si ya se aceptó, con la aceptación.
- **Avisa antes de que venza.** Un correo tres días antes, solo si la cotización sigue abierta.
- **Oculta costos y márgenes a los empleados.** El servidor no se los manda; no es solo que la pantalla no los muestre.
- **Separa las empresas en la base de datos.** La seguridad por filas niega los datos de otra empresa aunque la aplicación tuviera un error.
- **Importa tu lista de precios desde un CSV.** Ves qué es nuevo, qué cambia y qué está mal antes de guardar. Los precios dudosos se avisan, no se adivinan.
- **Quita la ubicación de las fotos.** Lo que la cámara escribió en ellas se borra antes de guardarlas.
- **No pierde lo que escribiste.** Los borradores sobreviven a una recarga, y dos personas no se pueden pisar el trabajo sin darse cuenta.
- **Inglés y español, teléfono y computadora, claro y oscuro.** Se puede usar solo con el teclado, y se revisa con [axe](https://github.com/dequelabs/axe-core) contra problemas de WCAG 2.2 A y AA.
- **Limita lo que puede gastar la IA.** Cada empresa tiene un límite diario y uno mensual, y el dueño ve cuánto costó cada llamada.
- **Se instala en tu propio servidor.** PostgreSQL, inicio de sesión, correo, cabeceras de seguridad y una copia de seguridad que se restaura en las pruebas.

## Qué no hace

- No mide a partir de fotos. Las medidas las escribe el contratista.
- No cobra pagos ni se conecta con programas de contabilidad.
- Una aceptación es un registro, no una firma certificada. Los impuestos son los que tú configures; esto no es asesoría legal ni fiscal.
- Al contratista no le llega un correo cuando el cliente contesta: las preguntas y respuestas aparecen en la app.
- No tiene segundo factor ni recuperación de contraseña por correo.
- **La IA y el correo reales usan tus propias cuentas.** Los adaptadores de [Claude](https://platform.claude.com/docs) y [Resend](https://resend.com) se prueban con respuestas de ejemplo escritas a partir de sus referencias oficiales. Un proyecto empieza por conectarlos a tu cuenta y probarlos ahí.

## La demo

Es la app completa, con su base de datos, dentro del navegador. El enlace de una cotización solo funciona en el navegador que la hizo, y no sale ningún correo.

**La demo no usa un modelo de IA real.** Su asistente sigue reglas fijas con un vocabulario corto, para que cualquiera pueda probar el camino gratis. Acierta 106 de 108 casos escritos y no adivina ninguna cantidad, pero sus reglas se ajustaron con esos mismos casos: eso protege contra retrocesos y dice poco de un modelo real.

- **Un recorrido guiado de cinco pasos.** De la lista de precios a una cotización que aceptas como si fueras el cliente.
- **Vuelve a empezar cuando quieras.** «Reiniciar demo» recupera los datos de ejemplo en todas las pestañas abiertas.
- **Avisa cuando el navegador no puede guardar.** Entonces funciona hasta que cierras la página.
- **Funciona en un teléfono lento.** La primera pantalla pesa menos de 200 kB; la base de datos que llega después, unos 6 MB en la primera visita.

## Cómo se adapta a un negocio

| | |
|---|---|
| Ya es un ajuste | Lista de precios, logo, impuestos, anticipo, vigencia, moneda, zona horaria, idioma de cada cotización, quién es dueño o empleado y los límites de la IA |
| Suele ser tarea del primer día | Importar la lista de precios real, el dominio, la cuenta de correo y la cuenta de IA |
| Necesita desarrollo | Unidades o reglas de otros oficios, impuestos por línea, pagos, conexión con contabilidad o CRM, otros idiomas |

El asistente lee los nombres de *tu* lista, así que un pintor y un plomero usan la misma app con listas distintas. La [guía de cliente](docs/client-guide.es.md) va de las primeras preguntas a la primera cotización real, y [Installing for a business](docs/install.md) tiene los pasos del servidor (en inglés).

## Cuánto costaría la IA

Es una estimación, no una factura: nada de esto se ha medido contra el servicio real.

| Modelo | Un borrador con notas | Un borrador con 3 fotos | 100 borradores al mes con fotos |
|---|---|---|---|
| Claude Opus 5.6 | $0.055 | $0.092 | $9.24 |
| Claude Sonnet 5.6 | $0.028 | $0.046 | $4.62 |
| Claude Haiku 5.5 | $0.0014 | $0.0023 | $0.23 |

- Precios por millón de tokens, de entrada y de salida: Opus $4 y $20, Sonnet $2 y $10, Haiku $0.10 y $0.50. Fuente: [precios de Claude](https://platform.claude.com/docs/en/about-claude/pricing), leídos el 23 de diciembre de 2026.
- Supone 3,000 tokens de entrada y 2,000 de salida por borrador. La lista de la demo, de unos 60 precios, y las instrucciones son unos 7,800 caracteres; la salida es un cálculo a ojo que incluye el razonamiento del modelo. Toda la entrada se cuenta al precio más alto, el de escribir la caché.
- Una foto de 1600 × 1200, el tamaño que manda la app, son 2,494 tokens según la [fórmula publicada](https://platform.claude.com/docs/en/build-with-claude/vision).
- El modelo es un ajuste. Cuál arma borradores bastante buenos por ese precio hay que medirlo con trabajos reales.

Si no se cambia, una empresa se detiene a las 50 llamadas en un día o a los $20 en 30 días.

## Cómo usarlo

Hace falta Node 22.18 o posterior. Sin cuentas, llaves ni archivo `.env`.

```sh
npm ci
npm run demo    # construye la app y la abre, con su base de datos dentro del navegador
npm run check   # estilo, tipos, pruebas unitarias y una prueba real en el navegador
```

La primera vez, `npm run check` descarga un navegador de pruebas si la máquina no tiene uno. Los demás comandos están en el [README en inglés](README.md#run-it), y la documentación técnica (en inglés) en [Architecture](docs/architecture.md), [Decisions](docs/decisions.md) y [Security](SECURITY.md).

## Contrátame

Soy Johnny Romo. Hago herramientas como esta para negocios pequeños: IA donde ayuda, y código sencillo y probado donde un error cuesta dinero.

**[Mira más de mi trabajo o escríbeme](https://johnnyromo5454.github.io/#hire)**

© Johnny Romo. Todos los derechos reservados. Ver [LICENSE](LICENSE).
