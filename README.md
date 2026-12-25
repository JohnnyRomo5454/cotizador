# AI Quotes

**English** · [Español](README.es.md)

Quotes for contractors, from a phone. You say what the job needs, an assistant drafts it from **your own price list**, you review it, and your customer accepts it from a link.

**[Live demo](https://johnnyromo5454.github.io/cotizador/)** · runs inside your browser, with no account and no cost. To run it on your computer: [`npm run demo`](#run-it).

| From notes to a draft | What is missing is asked, not guessed | The customer opens the link and accepts |
|---|---|---|
| <img src="docs/images/assistant-phone.png" width="260" alt="Notes about a bathroom job on a phone, with the button that prepares a draft"> | <img src="docs/images/draft-phone.png" width="260" alt="Draft lines with their price; the shower tile has no quantity and is marked to confirm"> | <img src="docs/images/customer-phone.png" width="260" alt="The page a customer opens: an optional item ticked, the total, a drawn name and the button to accept"> |

![Quote editor on a desktop, with the items on the left and the totals and margin on the right](docs/images/editor-desktop.png)

Real screenshots of the app. The companies, people and prices are invented.

## The problem

A contractor sees the job in the afternoon and writes the quote at night, from memory. It arrives late, a line is missing, or the price is last year's. Then nobody knows which version the customer said yes to.

Asking a chatbot for a quote does not fix it: it makes up prices and measures, and a wrong number costs real money.

## The solution

The assistant only does what a language model is good at: reading messy notes and finding the matching items in the price list. Prices come from the list, sums come from code, and what the notes do not say is asked. The contractor approves every quote before it goes out, and each version sent stays as it was.

## What it does

Every point here is covered by automated tests; [the evidence](docs/evidence.md) names them one by one.

- **Drafts from notes or dictation.** Each line says which words it comes from, and how an area or a length was worked out.
- **Your prices, never the AI's.** Prices and costs are not sent to the model, and any it writes is ignored.
- **Asks instead of guessing.** A quantity the notes do not give, or an item that is not on your list, is marked and blocks sending.
- **Nothing goes out without the owner.** They see exactly what the customer will receive. Employees prepare quotes but cannot send them.
- **Feet or meters.** A room measured in meters gets its quantity in feet when the price is by the foot, with the working shown.
- **Your currency.** Twelve to choose from, such as Canadian dollars, Mexican pesos or euros. The quote, the email and the PDF say which one it is.
- **Exact money.** Whole cents, with discounts, several taxes and a suggested deposit, rounded in one place.
- **The customer answers from their phone.** No account: they tick optional items, accept with a typed or drawn name, decline with a reason or ask a question.
- **What was sent does not change.** A change makes a new version, and an acceptance keeps the exact version, items, total, name and time.
- **Arriving twice counts once.** A double click or a repeated request sends, accepts or declines a single time.
- **The same PDF for both sides.** With your logo and, once accepted, the acceptance.
- **Reminds before it expires.** One email three days before, only if the quote is still open.
- **Hides costs and margins from employees.** They are left out of what the server sends, not only out of the screen.
- **Keeps companies apart in the database.** Row-level security refuses another company's data even if the application had a mistake.
- **Imports your price list from a CSV.** You see what is new, what changes and what is wrong before saving. Doubtful prices are reported, not guessed.
- **Removes the location from photos.** What the camera wrote in them is dropped before they are stored.
- **Does not lose what you typed.** Drafts survive a reload, and two people cannot overwrite each other without noticing.
- **English and Spanish, phone and desktop, light and dark.** Usable with the keyboard alone, and checked with [axe](https://github.com/dequelabs/axe-core) for WCAG 2.2 A and AA problems.
- **Limits what the AI can spend.** Each company has a daily and a monthly limit, and the owner sees what each call cost.
- **Installs on your own server.** PostgreSQL, sign-in, email, security headers, and a backup that is restored in the tests.

## What it does not do

- It does not measure from photos. The contractor writes the measures.
- It does not take payments or connect to accounting software.
- An acceptance is a record, not a certified signature. Tax rates are whatever you set; this is not legal or tax advice.
- The contractor gets no email when the customer answers: questions and answers appear in the app.
- There is no second factor and no password reset by email.
- **Live AI and email use your own accounts.** The [Claude](https://platform.claude.com/docs) and [Resend](https://resend.com) adapters are tested with sample responses written from their official references. A project starts by connecting them to your account and testing them there.

## The demo

It is the whole app, with its database, inside the browser. The link of a quote only works in the browser that made it, and no email leaves it.

**The demo does not use a real AI model.** Its assistant follows fixed rules with a short vocabulary, so anyone can try the path for free. It gets 106 of 108 written cases right and guesses no quantity, but its rules were tuned with those cases: that protects against regressions and says little about a real model.

- **A guided tour in five steps.** From the price list to a quote you accept as the customer.
- **Starts over when you want.** “Reset demo” brings the sample data back, in every open tab.
- **Says so when the browser cannot save.** It then works until the page is closed.
- **Works on a slow phone.** The first screen stays under 200 kB; the database that comes after is about 6 MB on a first visit.

## Fitting it to a business

| | |
|---|---|
| Already a setting | Price list, logo, taxes, deposit, how long a quote is valid, currency, time zone, language of each quote, who is owner or employee, and the limits of the AI |
| Usually a day-one task | Importing the real price list, the domain, the email account and the AI account |
| Needs development | Other trades' units or rules, taxes per line, payments, accounting or CRM connections, other languages |

The assistant reads the names in *your* list, so a painter and a plumber use the same app with different lists. The [client guide](docs/client-guide.md) goes from the first questions to the first real quote, and [Installing for a business](docs/install.md) has the steps on the server.

## What the AI would cost

An estimate, not a bill: nothing here has been measured against the live service.

| Model | A draft from notes | A draft with 3 photos | 100 drafts a month with photos |
|---|---|---|---|
| Claude Opus 5.6 | $0.055 | $0.092 | $9.24 |
| Claude Sonnet 5.6 | $0.028 | $0.046 | $4.62 |
| Claude Haiku 5.5 | $0.0014 | $0.0023 | $0.23 |

- Prices per million tokens, in and out: Opus $4 and $20, Sonnet $2 and $10, Haiku $0.10 and $0.50. Source: [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing), read on December 23, 2026.
- Assumes 3,000 tokens in and 2,000 out per draft. The demo's list of about 60 prices is some 7,800 characters with the instructions; the output is a guess that includes the model's reasoning. All input is counted at the higher price of writing the cache.
- A photo of 1600 × 1200, the size the app sends, is 2,494 tokens by the [published formula](https://platform.claude.com/docs/en/build-with-claude/vision).
- The model is a setting. Which one drafts well enough for the price has to be measured with real jobs.

By default a company stops at 50 calls a day and $20 in 30 days.

## Run it

Requires Node 22.18 or later. No accounts, keys or `.env` file.

```sh
npm ci
npm run demo    # builds the app and opens it, with its database inside your browser
npm run check   # lint, types, unit tests and a real browser test
```

The first `npm run check` downloads a test browser if the machine does not have one.

| Command | What it does |
|---|---|
| `npm run dev` | Development server for the web app |
| `npm start` · `npm run setup` | The app on a Node server, and creating its company and people |
| `npm test` · `npm run test:browser` | Unit and integration tests, and the browser ones |
| `npm run test:postgres` | Tests against a real PostgreSQL, given in `TEST_DATABASE_URL` |
| `npm run load` | How long it takes with thousands of quotes, on that same PostgreSQL ([results](docs/client-guide.md#5-how-it-grows)) |
| `npm run eval` | How the demo assistant does on each written case |

Built with TypeScript, React, Hono, PostgreSQL (and [PGlite](https://pglite.dev) in the browser), Zod, Vitest and Playwright. More in [Architecture](docs/architecture.md), [Decisions](docs/decisions.md) and [Security](SECURITY.md).

## Hire me

I am Johnny Romo. I build tools like this one for small businesses: AI where it helps, and plain, tested code where a mistake costs money.

**[See more of my work, or write to me](https://johnnyromo5454.github.io/#hire)**

© Johnny Romo. All rights reserved. See [LICENSE](LICENSE).
