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
10. **The browser backend is proven.** Hono with PGlite and row-level security runs in Chromium from the production build, and the same handler passes the same check on Node, in-process and over HTTP (`e2e/browser-backend.spec.ts`, `tests/backend-check.test.ts`). Two findings shape `packages/db`:
    - PGlite connects as a superuser, and [superusers bypass row-level security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), so every tenant transaction first switches to a restricted role.
    - PGlite saves to IndexedDB after a standalone query but [not after a transaction commits](https://github.com/electric-sql/pglite/blob/main/packages/pglite/src/base.ts), so the adapter saves explicitly. Without that, a reload loses data.
11. **Rates are integers in parts per million.** Basis points cannot hold real tax rates such as 8.875 %.
12. **Discount, then taxes.** Every tax applies to the subtotal after the discount, and taxes do not compound. A discount larger than the subtotal is limited to it and blocks sending. A fixed deposit is limited to the total.
13. **Margin is a share of the price**, after the discount and before taxes. It is unknown while any line lacks a cost, and it is calculated apart from the totals so it cannot reach the customer.
14. **A quote is valid through the end of its last day** in the company's time zone.
15. **Every lifecycle event names a version.** A repeat of an event that already happened succeeds without doing anything; an event about an older version is refused.
16. **TypeScript runs without a build step on Node 22.18+**, which strips types natively. TypeScript stays on 6.0 because typescript-eslint does not support 7 yet.
