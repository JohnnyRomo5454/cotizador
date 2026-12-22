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
17. **Browser tabs share one database** through [PGlite's worker](https://pglite.dev/docs/multi-tab-worker). With one instance per tab, two tabs overwrote each other's data. Errors lose their PostgreSQL code on the way, so repositories never branch on error codes.
18. **Sessions are random tokens in a header**, stored only as a hash and valid for 12 hours. A cookie is not possible in the demo, because a page cannot set one on a request it answers itself. A real sign-in is still to be built; until then only the demo has a way in.
19. **Employees prepare quotes; the owner decides prices.** Employees do not receive costs or margins at all, and they cannot change the price list or the settings.
20. **A quote copies price and cost from the list** when the line is added. Later changes to the list do not reach it. If a line's unit differs from the list, the price is not reused.
21. **Imports never guess.** `1.234` could be one dollar or a thousand, so the row is reported instead. Cells that start like a formula are refused. An import saves all its rows or none, and a file without a cost column leaves costs as they were.
22. **Same name and unit means same item**, ignoring case and spaces but not accents: "año" and "ano" are different words. Searches do ignore accents.
23. **A draft saves itself, and keeps a copy in the browser until the server has it.** The copy belongs to one user, because an owner's holds costs that an employee must not read. Each save states the revision it started from; after a conflict the person chooses between their text and the saved one.
24. **Photos are for the contractor.** They are attached to a draft and never appear in the customer's view. The browser re-encodes them before upload, which shrinks them and drops camera metadata (`e2e/photos.spec.ts`).
25. **Routes live after the `#`, and there is no router or component library.** The demo is served as static files, where a path such as `/quotes/5` would not exist.
26. **Typed numbers follow US notation:** `1,200` is twelve hundred and `1,5` is one and a half. Money is shown in US dollars in both languages, formatted for `en-US` or `es-US`.
27. **The customer's view is built from a separate type** that has no field for cost or margin (`packages/domain/src/customer-document.ts`), so a screen cannot show them by mistake.
