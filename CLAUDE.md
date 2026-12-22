# Reglas del repo ai-quotes

Dueño: Johnny Romo. Proyecto de portafolio para Upwork: **cotizador con IA para contratistas**. El contratista dicta o escribe el trabajo y sube fotos, la IA arma el borrador con SU lista de precios, él revisa, y el cliente aprueba desde un enlace.

Lo ven clientes: cada archivo público tiene que parecer de un producto serio.

## Antes de escribir código
Lee en este orden, y nada más que lo que haga falta:
1. Este archivo.
2. Tu cola: `trabajo/colas/COLA-NN.md`.
3. `docs/architecture.md` y `docs/decisions.md`.

## Reglas que no se rompen
1. **Todo es demo.** Empresas y personas inventadas, dominios `.test`, teléfonos `555-01XX`. Nunca pedir a Johnny cuentas, llaves, pagos ni pruebas a mano. Lo real se prueba con respuestas grabadas (fixtures). No copiar código, datos ni marca de otros repos privados.
2. **La IA nunca pone precios ni hace sumas.** Elige partidas de la lista de precios y propone cantidades. El código calcula. Lo que no está en la lista queda como «sin precio» y bloquea el envío.
3. **La IA no adivina medidas** por una foto. Las pregunta o las marca para confirmar.
4. **Nada llega al cliente sin que el contratista lo apruebe.**
5. **El dinero va en centavos enteros.** Nunca decimales flotantes. El redondeo está en un solo lugar y tiene tests.
6. **Lo enviado no se modifica.** Un cambio crea una versión nueva; la aceptación apunta a una versión exacta.
7. **Todo pertenece a una empresa (`tenantId`).** Sin tenant no se lee ni se escribe, y la base de datos también lo impide.
8. **Todo puede llegar dos veces.** Enviar, aceptar y rechazar son idempotentes y tienen test.
9. **Nada inventado sobre APIs externas.** Se comprueba en la documentación oficial y se anota el enlace. Si no se pudo: `[VERIFICAR]`.
10. **Sin promesas legales ni fiscales.** La aceptación es un registro, no una «firma certificada»; los impuestos son configurables.
11. **Los README solo prometen lo que un test demuestra.** La IA falsa de la demo se presenta como demo.

## Forma de trabajo
- Las colas van **en orden y de a una**. Índice en `trabajo/TAREAS.md`.
- **Al empezar:**
  1. `git fetch origin` y une `origin/main` (si existe). Si te indicaron la rama de la cola anterior, únela también.
  2. Lee `trabajo/ESTADO.md`. Si dice `en_progreso` por otra cola y empezó hace menos de 3 horas, avisa y termina. Si es más viejo, o es tu cola, retómala desde lo que haya en git.
  3. Escribe `en_progreso`, la cola y la hora; commit y push.
- **Revisión de la cola anterior**, antes de lo nuevo:
  - Lee su diff y su reporte, corre `npm run check` y abre la demo.
  - Escribe y ejecuta al menos 5 casos que esa cola no probó (bordes, repetidos, desorden, idioma, otra empresa).
  - Escribe `trabajo/revisiones/cola-NN.md`: APROBADA o CORREGIR, con gravedad, cómo se reproduce y cómo se arregló.
  - Si es CORREGIR, se arregla primero, con un test por arreglo.
- **Al terminar:**
  1. Revisa los criterios de aceptación uno por uno. Si falta uno, no está terminada.
  2. `npm run check` en verde.
  3. Escribe `trabajo/REPORTE.md` (se reemplaza): qué se hizo, cómo se comprobó, qué falló, qué queda y avisos.
  4. Marca `trabajo/TAREAS.md`, pon `trabajo/ESTADO.md` en `libre`, commit.
  5. `git push origin HEAD:main`. Si lo rechaza, sube a tu rama y di su nombre. Nunca `--force`.
- Si algo no se puede hacer: ⛔ BLOQUEADO con el motivo, y sigue con lo demás.

## Código
- Node 22+, TypeScript estricto, ESM, Zod para todo dato que entra. Vitest, ESLint y Playwright.
- Código, comentarios, commits y documentación pública **en inglés**. `trabajo/` y este archivo, en español.
- La interfaz está en inglés y español.
- Sin `any`, sin `@ts-ignore`, sin tests saltados, sin `TODO` sueltos.
- Reloj, ids y azar inyectados: ningún test depende de la hora ni de la red.
- Una dependencia nueva se justifica en el reporte (licencia, mantenimiento, por qué no a mano).
- Al usuario nunca le llega un error técnico. Los logs no llevan llaves, ni teléfonos o correos completos.

## Reutilizar
`AI-automation` (repo público de Johnny, `src/core`) ya tiene adaptadores de IA, retry y logger con secretos ocultos. Míralos y copia lo que sirva, anotando el commit de origen en `docs/origin.md`.

## Ahorro de tokens
- No releas el repo entero: usa `git diff` y busca por nombre.
- Salidas cortas (`| tail -30`). `npm ci` solo si cambió `package-lock.json` o falta `node_modules`.
