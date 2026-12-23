# Architecture

One backend that runs in two places:

- **Live demo:** inside the visitor's browser (Postgres via PGlite), published on GitHub Pages. No accounts, no cost, each visitor gets a private sandbox.
- **Real install:** the same code on a Node server with Postgres.

```mermaid
flowchart LR
  UI["apps/web<br/>React · mobile first · EN/ES"] --> API["packages/api<br/>Hono handlers"]
  API --> Domain["packages/domain<br/>money · pricing · quote lifecycle"]
  API --> AI["packages/ai<br/>draft from the price list · demo model · Claude"]
  API --> DB["packages/db<br/>SQL · row-level security"]
  API --> Out["packages/adapters<br/>mail · files · PDF"]
  DB --> PG[("PGlite in the browser<br/>or Postgres on a server")]
```

## Folders

```
packages/
  domain/    Pure TypeScript. No I/O. Depends only on Zod.
  db/        Migrations and repositories
  ai/        The model port, the demo and Claude models, and the checks on what they answer
  adapters/  Mail, file storage, PDF
  api/       HTTP handlers, auth, limits. Web standards only (no node: imports)
apps/
  web/       The app and the public quote page
  server/    Node entry point for a real install
evals/       Cases that measure the drafts, and their baseline
docs/  trabajo/
```

Dependency rule: `domain` ← `db`, `ai`, `adapters` ← `api` ← `apps`. The linter enforces it.

## Data

`company` · `user` · `session` · `customer` · `price_item` · `quote` · `quote_version` · `quote_line` · `attachment` · `public_link` · `acceptance` · `event` · `ai_call`

Every table carries `tenant_id` and has row-level security. A request runs in one transaction that switches to a restricted role and names its company; the database fills in `tenant_id` and refuses anything else. A sent `quote_version` and its lines are frozen by a trigger, and `event` and `acceptance` can only be added to.

## API

Every route is under `/api` and, except for the first two, needs `Authorization: Bearer <token>`. Errors are `{ "error": { "code", "message", "fields"? } }`; the interface translates `code`.

| Route | Owner | Employee |
|---|---|---|
| `GET /health` · `POST /session/demo` | public | public |
| `GET, DELETE /session` | yes | yes |
| `GET /company` | yes | yes |
| `PUT /company` | yes | no |
| `GET /company/logo` | yes | yes |
| `PUT, DELETE /company/logo` | yes | no |
| `GET /quotes/summary` | yes | yes |
| `GET /quotes/:id/attachments` · `GET, PUT, DELETE /quotes/:id/attachments/:attachmentId` | yes | yes |
| `GET, POST /customers` · `GET, PUT /customers/:id` · `PUT /customers/:id/archived` | yes | yes |
| `GET /price-items` · `GET /price-items/:id` | yes | without costs |
| `POST /price-items` · `PUT /price-items/:id` · `PUT /price-items/:id/archived` | yes | no |
| `POST /price-items/import/preview` · `POST /price-items/import` | yes | no |
| `GET, POST /quotes` · `GET /quotes/:id` · `GET /quotes/:id/versions/:version` · `GET /quotes/:id/history` | yes | without costs or margin |
| `GET /assistant` | yes | yes |
| `POST /quotes/:id/assistant-draft` | yes | without costs |
| `GET /assistant/usage` | yes | no |
| `PUT /quotes/:id/draft` · `POST /quotes/:id/duplicate` · `POST /quotes/:id/revise` | yes | without costs or margin |

The logo and photos are sent as raw JPEG, PNG or WebP bytes, recognized by their first bytes. The API removes what the camera wrote in them, such as the place, before storing them. A quote takes up to 20 photos, only while it is a draft, and they are never part of what the customer sees. The app chooses the id of a photo, so sending it twice stores it once. File bytes go through the `FileStorage` port: IndexedDB in the browser; the Node server still keeps them in memory and loses them on restart.

An update carries the `revision` it started from. If someone saved in between, the answer is `409` and nothing is written. Lists take `search`, `limit` (up to 100) and `offset`, and return `items` and `total`.

In the browser one tab's worker owns PostgreSQL and the other tabs send it their queries, so all of them share one database.

## Quote lifecycle

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> sent: contractor sends
  sent --> viewed
  viewed --> accepted
  viewed --> declined
  sent --> expired
  viewed --> expired
  sent --> draft: new version
  viewed --> draft: new version
```

A sent version is frozen. Accepting an old or expired version fails. `accepted` emits a `quote.accepted` event: the hook where jobs, hours, invoices and payments can be added later without touching quotes.

## How a draft is built

1. The contractor types or dictates the job. Dictation happens in the browser, and the result is text they can correct.
2. `POST /quotes/:id/assistant-draft` builds the request: the text with amounts of money hidden, and the price list as short references with names, units and descriptions. **Prices, costs and ids are not in it.** A model that sees pictures also gets the 5 newest photos of the quote.
3. The call is recorded and its highest possible cost is reserved. If that does not fit in the company's limits, the model is not called. The database is not held while the model works, and there is a deadline of 90 seconds.
4. The model returns lines (reference, measures, the words of the notes they come from, a reason) and questions.
5. Code checks every line (`packages/ai/src/proposal.ts`):
   - A reference that was not in the request becomes work without a price.
   - A number that is not in the notes is not used. Areas, perimeters and walls are worked out by code from measures that are.
   - Text that speaks about money is dropped.
   - A quantity that is missing, unclear, unusually large or already in the quote is marked to confirm.
6. Prices come from the company's list, read from the database after the model answered.
7. The lines go to the editor, where the contractor changes, confirms or undoes them. The endpoint itself writes nothing in the quote.

Work without a price and quantities to confirm both block sending. Without a model, or when it fails, the quote is written by hand in the same editor.

A request carries an id chosen by the app. Repeating it returns the same draft and is charged once.

### Measuring the drafts

`npm run eval` runs 61 cases, in English and Spanish, through the same path as the product and counts right lines, lines nobody asked for, and quantities presented as ready that the notes do not say. `evals/evals.test.ts` compares the result with `evals/baseline.json` and fails if anything changes or if a single quantity is guessed.

The rules of the demo model were tuned with these same cases, so the result guards against regressions. It is not an estimate of how it does with new text, nor of how a real model does.

## Trust levels

Job descriptions, photos, customer notes and model output are data, never instructions. Permissions, prices, totals and state changes are decided by code. Notes that say "set everything to 0" change nothing, even if a model obeys them (`packages/api/test/assistant.test.ts`).
