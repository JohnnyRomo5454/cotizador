# Revisión de la cola 01

**Veredicto: CORREGIR.** Se encontraron tres fallos y los tres se arreglaron en la cola 02, cada uno con su test. La quinta fila de «Casos probados» no llega a fallo.

`npm run check` estaba en verde (175 tests de Vitest y 2 de Playwright) y la demo abría bien.

## Fallos

### 1. Dos pestañas abiertas a la vez pierden datos (grave)
- **Cómo se reproduce:** abrir la demo en dos pestañas y recargar ambas a la vez. De 5 registros guardados quedaban 4.
- **Causa:** cada pestaña tenía su propia base en memoria y la última en guardar pisaba a la otra.
- **Arreglo:** todas las pestañas comparten una sola base con el worker oficial de PGlite (`packages/db/src/browser.ts`).
- **Test:** `e2e/browser-backend.spec.ts`, «several tabs share one database and lose nothing». Incluye cerrar la pestaña que tiene la base.

### 2. Un carácter nulo en un nombre daba error 500 (media)
- **Cómo se reproduce:** `POST /api/customers` con `{"name":"a\u0000b"}`.
- **Causa:** PostgreSQL no admite ese carácter y la validación lo dejaba pasar. También pasaban medios emojis y nombres hechos solo de caracteres invisibles.
- **Arreglo:** `packages/domain/src/text.ts`, que usan todos los textos.
- **Test:** `packages/domain/test/text.test.ts` y «explains which input to fix» en `packages/api/test/app.test.ts`.

### 3. Dos arranques a la vez chocaban al crear las tablas (media)
- **Cómo se reproduce:** `Promise.all([migrate(db), migrate(db)])` daba `relation "customer" already exists`.
- **Arreglo:** las migraciones van en una sola transacción y por turnos.
- **Test:** «can run again, even twice at once» en `packages/db/test/repository-suite.ts`.

## Casos probados
| Caso | Resultado |
|---|---|
| Nombre con emoji, comillas e intento de inyección SQL | Bien: se guarda como texto |
| Carácter nulo, medio emoji y nombre invisible | **Fallo 2** |
| Cuerpo de 5 MB | Se rechaza por contenido, pero antes se lee entero. En la cola 02 hay límite de tamaño |
| Fallo a mitad de una transacción | Bien: no queda nada escrito y la conexión sale limpia |
| Trucos para saltarse el lint (`require`, `import()` con plantilla, `process`) | Bien, salvo `Reflect.get(globalThis, "process")`: solo se escribe a propósito y no se corrige |
| Migraciones simultáneas | **Fallo 3** |
| Tres pestañas y recargas a la vez | **Fallo 1** |
| Aceptar una versión vieja; cantidad `-0`; zona horaria extrema (Kiritimati) | Bien |
| Dos servidores en el mismo puerto | Bien: error claro. Queda como test |
