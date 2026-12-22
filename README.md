# AI Quotes

AI-assisted quotes for contractors: describe the job by voice or text, add photos, review the draft built from **your own price list**, and send your customer a link to approve it.

**Status: in development.** The contractor's app works as a demo: quotes, customers, price list and settings. The AI draft, voice input, the customer link and the PDF are planned, not built yet.

| On a phone | What the customer will see |
|---|---|
| <img src="docs/images/home-phone.png" width="300" alt="Home screen on a phone with draft, sent and accepted amounts above the list of quotes"> | <img src="docs/images/preview-phone.png" width="300" alt="Preview of a quote with items, quantities, prices and amounts, and no costs"> |

![Quote editor on a desktop, with the items on the left and the totals and margin on the right](docs/images/editor-desktop.png)

The companies and people shown are invented.

## What works today

In the app:

- **Write a quote on a phone.** Pick a customer, search your price list, change quantities and see the totals at once. Add notes and job photos, then preview what the customer will see, which never includes costs, margin or photos.
- **Nothing typed gets lost.** Drafts save themselves and survive a reload. If the same draft was changed in another tab, you choose which version to keep.
- **Run the business side.** Customers, the price list with CSV import, logo, taxes, deposit, validity and language.
- **Made for real use.** English and Spanish, light and dark, keyboard use, and checked for WCAG 2.1 A and AA problems with [axe](https://github.com/dequelabs/axe-core). Tested at phone (390 pixels) and desktop (1280 pixels) widths; very long names, 200 lines and seven-figure amounts are tested on the phone.
- **Photos lose the camera's metadata,** such as where they were taken, before they are stored.

Underneath:

- **Exact money.** Prices are whole cents and quantities are thousandths, so nothing is lost to floating point. Line totals, discounts, several taxes, a suggested deposit and the contractor's margin are calculated by code.
- **Your price list, imported safely.** A CSV from Excel, in English or Spanish, is previewed first: what is new, what changes and what is wrong with each row. Doubtful prices are reported, never guessed.
- **Quotes that stay put.** Each one keeps the prices it was written with, has its own number and history, and can be duplicated or revised.
- **Owner and employee roles.** Employees prepare quotes without ever receiving costs or margins.
- **Two people cannot overwrite each other.** The second save is refused instead of silently winning.
- **Nothing goes out half-priced.** A line without a price, an empty quote or a discount larger than the job blocks sending.
- **A strict quote lifecycle.** Changing a sent quote starts a new version, and an old or expired version cannot be accepted. Sending, accepting or declining twice has the same effect as doing it once.
- **One backend, two places.** The same API and PostgreSQL rules run inside a browser tab and on a Node server.
- **Companies are kept apart by the database** with row-level security, not only by application code.

Each of these is covered by automated tests.

## Try it

Requires Node 22.18 or later. No accounts, keys or `.env` file.

```sh
npm ci
npm run dev     # the app, with its backend and database running inside your browser
npm run check   # lint, types, unit tests and a real browser test
```

The first `npm run check` downloads a test browser if the machine does not have one.

| Command | What it does |
|---|---|
| `npm run dev` | Development server for the web app |
| `npm run demo` | Builds the web app and opens the production version |
| `npm start` | API on a Node server; settings in [`.env.example`](.env.example) |
| `npm test` | Unit and integration tests |
| `npm run lint` · `npm run typecheck` | Static checks |

The entry screen asks only whether to come in as the owner or as an employee. `/backend-check.html` is a technical page that checks the database inside the browser.

There is no real sign-in yet, so `npm start` only answers `/api/health`. To try the API with an invented company, set `DEMO_MODE=true` in `.env`; the routes are listed in [Architecture](docs/architecture.md#api).

## How it is organized

`domain` ← `db`, `ai`, `adapters` ← `api` ← `apps`. The linter fails when an import breaks that rule, or when code meant for the browser imports a Node module.

- [Architecture](docs/architecture.md)
- [Decisions](docs/decisions.md)
- [Security](SECURITY.md)

© Johnny Romo. All rights reserved. See [LICENSE](LICENSE).
