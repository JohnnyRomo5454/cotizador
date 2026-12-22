# Architecture

One backend that runs in two places:

- **Live demo:** inside the visitor's browser (Postgres via PGlite), published on GitHub Pages. No accounts, no cost, each visitor gets a private sandbox.
- **Real install:** the same code on a Node server with Postgres.

```mermaid
flowchart LR
  UI["apps/web<br/>React · mobile first · EN/ES"] --> API["packages/api<br/>Hono handlers"]
  API --> Domain["packages/domain<br/>money · pricing · quote lifecycle"]
  API --> AI["packages/ai<br/>draft from catalog · mock · Claude"]
  API --> DB["packages/db<br/>SQL · row-level security"]
  API --> Out["packages/adapters<br/>mail · files · PDF"]
  DB --> PG[("PGlite in the browser<br/>or Postgres on a server")]
```

## Folders

```
packages/
  domain/    Pure TypeScript. No I/O. Depends only on Zod.
  db/        Migrations and repositories
  ai/        Drafting, transcription port, evals
  adapters/  Mail, file storage, PDF
  api/       HTTP handlers, auth, limits. Web standards only (no node: imports)
apps/
  web/       The app and the public quote page
  server/    Node entry point for a real install
docs/  trabajo/
```

Dependency rule: `domain` ← `db`, `ai`, `adapters` ← `api` ← `apps`. The linter enforces it.

## Data

`company` · `user` · `session` · `customer` · `price_item` · `quote` · `quote_version` · `quote_line` · `attachment` · `public_link` · `acceptance` · `event`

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
| `PUT /quotes/:id/draft` · `POST /quotes/:id/duplicate` · `POST /quotes/:id/revise` | yes | without costs or margin |

The logo and photos are sent as raw JPEG, PNG or WebP bytes, recognized by their first bytes. A quote takes up to 20 photos, only while it is a draft, and they are never part of what the customer sees. The app chooses the id of a photo, so sending it twice stores it once. File bytes go through the `FileStorage` port: IndexedDB in the browser; the Node server still keeps them in memory and loses them on restart.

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

1. The contractor types or dictates the job and adds photos.
2. The model receives the text, the photos and the price list (names, units, ids; **never prices**).
3. It returns line proposals (`priceItemId`, quantity, reason) and questions. Zod validates the shape.
4. Code rejects unknown ids, impossible quantities and anything that looks like a price, then calculates totals.
5. Work with no matching item becomes a line with no price, which blocks sending.
6. The contractor edits and sends.

## Trust levels

Job descriptions, photos, customer notes and model output are data, never instructions. Permissions, prices, totals and state changes are decided by code.
