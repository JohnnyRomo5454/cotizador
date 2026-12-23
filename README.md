# AI Quotes

AI-assisted quotes for contractors: describe the job by voice or text, add photos, review the draft built from **your own price list**, and send your customer a link to approve it.

**Status: in development.** The whole path works: dictate the job, review the draft, send it, and the customer accepts it from a link and keeps a PDF. There are two ways to run it: a demo that lives entirely inside the visitor's browser, and an install on your own server with PostgreSQL ([guide](docs/install.md)). In the demo the link only works in the browser that made it, and no email leaves it.

| From notes to a draft | What is missing is asked, not guessed | The customer opens the link and accepts |
|---|---|---|
| <img src="docs/images/assistant-phone.png" width="260" alt="Notes about a bathroom job on a phone, with the button that prepares a draft"> | <img src="docs/images/draft-phone.png" width="260" alt="Draft lines with their price; the shower tile has no quantity and is marked to confirm"> | <img src="docs/images/customer-phone.png" width="260" alt="The page a customer opens: an optional item ticked, the total, a drawn name and the button to accept"> |

![Quote editor on a desktop, with the items on the left and the totals and margin on the right](docs/images/editor-desktop.png)

The companies and people shown are invented.

## What works today

In the app:

- **Write a quote on a phone.** Pick a customer, search your price list, change quantities and see the totals at once. Add notes and job photos, then preview what the customer will see, which never includes costs, margin, private notes or photos.
- **Start from notes.** Write or dictate the job, and an assistant proposes items from your price list, with the reason for each one and how an area or length was worked out. It asks about what is missing. You change, confirm or undo everything.
- **Send it as a link.** You see exactly what the customer will get before it goes. The link needs no account, expires, and can be turned off at any moment. A quote can also go out by email, with a reminder three days before it expires.
- **The customer answers from their phone.** They accept with a typed or drawn name, tick optional items and see the new total, decline with a reason, or ask a question that you answer in the app. The page is in the language of the quote.
- **A PDF of the exact version,** with your logo and the acceptance. It has the same amounts as the screen, and comes out byte for byte the same in the browser and on the server.
- **Nothing typed gets lost.** Drafts save themselves and survive a reload. If the same draft was changed in another tab, you choose which version to keep.
- **Run the business side.** Customers, the price list with CSV import, logo, taxes, deposit, validity and language.
- **Made for real use.** English and Spanish, light and dark, keyboard use, and checked for WCAG 2.1 A and AA problems with [axe](https://github.com/dequelabs/axe-core). Tested at phone (390 pixels) and desktop (1280 pixels) widths; very long names, 200 lines and seven-figure amounts are tested on the phone.
- **Photos lose the camera's metadata,** such as where they were taken, before they are stored.
- **Know what the assistant costs.** The owner sees the latest calls and their cost, and each company has a daily and a monthly limit.

Underneath:

- **Exact money.** Prices are whole cents and quantities are thousandths, so nothing is lost to floating point. Line totals, discounts, several taxes, a suggested deposit and the contractor's margin are calculated by code.
- **Your price list, imported safely.** A CSV from Excel, in English or Spanish, is previewed first: what is new, what changes and what is wrong with each row. Doubtful prices are reported, never guessed.
- **Quotes that stay put.** Each one keeps the prices it was written with, has its own number and history, and can be duplicated or revised.
- **Owner and employee roles.** Employees prepare quotes without ever receiving costs or margins.
- **Two people cannot overwrite each other.** The second save is refused instead of silently winning.
- **The assistant cannot touch prices.** They are never sent to it, and code ignores any it returns. Prices always come from your list, and totals from code.
- **Nothing goes out half-priced.** A line without a price, a quantity to confirm, an empty quote or a discount larger than the job blocks sending.
- **What was accepted can be checked.** Each sent version has a fingerprint (SHA-256) of everything the customer was offered. The acceptance keeps that fingerprint, the chosen items, the total, the name and the time. It is a record, not a certified signature.
- **A strict quote lifecycle.** Changing a sent quote starts a new version, and an old or expired version cannot be accepted. Sending, accepting or declining twice has the same effect as doing it once.
- **One backend, two places.** The same API and PostgreSQL rules run inside a browser tab and on a Node server with PostgreSQL.
- **A real install has sign-in,** keeps files on disk, sends email through Resend and serves the app with security headers and request limits. Its backup and restore are written down and tested.
- **Companies are kept apart by the database** with row-level security, not only by application code.

Each of these is covered by automated tests.

## The demo

- A five-step guided tour, from the price list to an accepted quote.
- **Reset demo** brings the sample data back, in every open tab.
- It works from a project path such as GitHub Pages gives, and reloading any screen keeps you there.
- Where the browser does not let the page save anything, it says so and works until the page is closed.
- A first visit on a simulated slow 4G phone has limits that the tests enforce: 200 kB and 6 seconds for the first screen, 7 MB and 75 seconds until the sample company is ready. The database that runs inside the browser is what makes it that large.

`.github/workflows/pages.yml` publishes it from `main` once GitHub Pages is turned on for the repository, with **GitHub Actions** as the source.

## About the AI in the demo

**The demo does not use a real AI model.** Its assistant follows fixed rules with a short vocabulary in English and Spanish, so that anyone can try the whole flow without an account or a cost. It does not look at photos.

`npm run eval` checks it with 61 written cases; it gets 59 right and guesses no quantity. Its rules were tuned with those same cases, so the number protects against regressions. It does not say how well a real model would do.

A server can use Claude instead, with a key and the settings in [`.env.example`](.env.example). That adapter is tested with sample responses written from the official documentation. It has not been run against the live service.

Dictation uses the speech recognition of the browser, where there is one. Some browsers send the audio to their own service.

## About email in the demo

**The demo sends no email.** What your customers would receive appears in a demo mailbox, under Settings. An install can send through [Resend](https://resend.com); that adapter is tested with sample responses written from the official SDK and has not been run against the live service. Without it, you copy the link and share it yourself.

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
| `npm start` | The app on a Node server; settings in [`.env.example`](.env.example) |
| `npm run setup` | Creates the company and the people of an install |
| `npm run test:postgres` | Tests against a real PostgreSQL, given in `TEST_DATABASE_URL` |
| `npm test` | Unit and integration tests |
| `npm run eval` | Shows how the demo assistant does on each evaluation case |
| `npm run lint` · `npm run typecheck` | Static checks |

The entry screen asks only whether to come in as the owner or as an employee. `/backend-check.html` is a technical page that checks the database inside the browser.

`npm start` needs a database, a folder for files and the public address; it names whatever is missing. [Installing](docs/install.md) has the steps, with Docker and without. The routes are listed in [Architecture](docs/architecture.md#api).

## How it is organized

`domain` ← `db`, `ai`, `adapters` ← `api` ← `apps`. The linter fails when an import breaks that rule, or when code meant for the browser imports a Node module.

- [Installing for a business](docs/install.md)
- [Architecture](docs/architecture.md)
- [Decisions](docs/decisions.md)
- [Security](SECURITY.md)

© Johnny Romo. All rights reserved. See [LICENSE](LICENSE).
