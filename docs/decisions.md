# Decisions

1. **The demo runs in the browser.** A free link that always works sells better than a server that sleeps or costs money. Consequence: a public quote link works only in the same browser in the demo; the app says so and offers "See as customer". Links that work across devices need the server install.
2. **`packages/api` uses web standards only**, so the same handlers run in the browser and on Node.
3. **Postgres everywhere** (PGlite in demo and tests). One SQL dialect, row-level security in both.
4. **Money is integer cents; quantities are integers in thousandths.** Rounding: half-up per line, then taxes on the subtotal.
5. **The model never sees or writes prices.**
6. **Demo AI is a deterministic mock** that handles the prepared sample jobs and simple phrases. It says so on screen. Real photo and language understanding needs a paid model through an adapter.
7. **Voice:** browser speech recognition when available, always with a text box. [VERIFICAR] browser support and where audio is processed.
8. **Acceptance, not certified e-signature:** typed or drawn name, time, version hash. No legal claim.
9. **Out of scope:** payments, invoices, scheduling, time tracking, accounting.
