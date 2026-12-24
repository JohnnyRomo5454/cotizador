# De la primera llamada a un contratista que envía cotizaciones

[English](client-guide.md) · **Español**

## 1. Qué preguntar

| Pregunta | Qué decide |
|---|---|
| ¿Me mandas tu lista de precios, tal como está? | La primera importación. Sin precios no hay nada que cotizar |
| Tres cotizaciones que ya enviaste | Cómo describen un trabajo, y con qué comparar para saber que la app acierta |
| ¿Qué impuestos cobras? ¿Cuánto es el anticipo? ¿Cuánto dura una cotización? | Los ajustes de la empresa |
| ¿Quién cotiza y quién puede ver costos y márgenes? | Dueños y empleados |
| ¿Quieres enviar correos desde tu dominio? | La cuenta de Resend |
| ¿Cotizas en inglés, español o los dos? | El idioma de cada cotización |
| ¿En qué moneda? | Hoy la app escribe dólares de Estados Unidos. Ver abajo |

## 2. De lo que pide a dónde va

| El contratista pide | Es | Dónde |
|---|---|---|
| Otros precios, impuestos, anticipo, logo, vigencia | Un ajuste | La app |
| Otro oficio | Otra lista de precios | La app: el asistente lee los nombres de *su* lista |
| Otras palabras en los correos | Un texto | `packages/api/src/mail-text.ts` |
| Otras palabras en la cotización o el PDF | Un texto | `packages/domain/src/document-text.ts` |
| Otra unidad, como yardas cúbicas | Desarrollo pequeño | `unitSchema` en `packages/domain`, sus nombres en los dos idiomas y una migración |
| Otra moneda | Desarrollo pequeño | `formatMoney` en `packages/domain` y un ajuste de la empresa |
| Enterarse cuando aceptan: CRM, chat, factura | Una conexión | `onQuoteEvent` en `apps/server/src/install.ts` |
| Otro servicio de correo u otro modelo de IA | Un adaptador | `packages/adapters`, `packages/ai` |
| Impuestos por línea, pagos, contabilidad | Un proyecto propio | Se planea aparte |

El revisor de tipos y las pruebas dicen qué falta después de cada cambio: `npm run check`.

## 3. El orden que funciona

1. **Instálala** en su servidor: [guía de instalación](install.md) (en inglés).
2. **Importa la lista de precios.** La app dice cuáles son dudosos. Resuélvelos con el contratista.
3. **Repite sus tres cotizaciones** y compara los totales al centavo.
4. **Envíate una**: abre el enlace en un celular, acéptala y mira el PDF.
5. **Conecta el asistente** con su límite diario y mensual, y pruébalo con diez notas reales suyas.
6. **Que envíe la primera real** contigo al lado.

## 4. Antes de que la use

- [ ] Las tres cotizaciones viejas dan el mismo total.
- [ ] Un empleado entra y no ve costos ni márgenes.
- [ ] Un recordatorio y una respuesta llegan por correo desde su dominio.
- [ ] La [copia de seguridad](install.md#back-up) corre cada día y se restauró una vez.
- [ ] Sabe que la aceptación es un registro, no una firma certificada.

## 5. Cómo crece

Una instalación atiende a varias empresas, separadas por la base de datos. Cada una entra a la suya. Un servidor alcanza para muchos contratistas: una cotización son unas pocas filas. Lo que más tarda, la IA y los correos, espera fuera de la base de datos.
