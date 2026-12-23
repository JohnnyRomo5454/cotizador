# Decisions

1. **The demo runs in the browser.** A free link that always works sells better than a server that sleeps or costs money. Consequence: a public quote link works only in the same browser in the demo; the app says so and offers "See as customer". Links that work across devices need the server install.
2. **`packages/api` uses web standards only**, so the same handlers run in the browser and on Node.
3. **Postgres everywhere** (PGlite in demo and tests). One SQL dialect, row-level security in both.
4. **Money is integer cents; quantities are integers in thousandths.** Rounding: half-up per line, then taxes on the subtotal.
5. **The model never sees or writes prices.**
6. **Demo AI is a set of fixed rules** that handles the prepared sample jobs and simple phrases, and does not look at photos. It says so on screen. Real photo and language understanding needs a paid model through an adapter.
7. **Voice:** browser speech recognition when available, always with a text box. Support is [limited and often behind a prefix](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition), and some browsers send the audio to a server to recognize it, so the app says that before it is used.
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
18. **Sessions are random tokens in a header**, stored only as a hash and valid for 12 hours. A cookie is not possible in the demo, because a page cannot set one on a request it answers itself.
19. **Employees prepare quotes; the owner decides prices.** Employees do not receive costs or margins at all, and they cannot change the price list or the settings.
20. **A quote copies price and cost from the list** when the line is added. Later changes to the list do not reach it. If a line's unit differs from the list, the price is not reused.
21. **Imports never guess.** `1.234` could be one dollar or a thousand, so the row is reported instead. Cells that start like a formula are refused. An import saves all its rows or none, and a file without a cost column leaves costs as they were.
22. **Same name and unit means same item**, ignoring case and spaces but not accents: "año" and "ano" are different words. Searches do ignore accents.
23. **A draft saves itself, and keeps a copy in the browser until the server has it.** The copy belongs to one user, because an owner's holds costs that an employee must not read. Each save states the revision it started from; after a conflict the person chooses between their text and the saved one.
24. **Photos are for the contractor.** They are attached to a draft and never appear in the customer's view. The browser re-encodes them before upload, which shrinks them, and the API removes camera metadata whatever sent them (`packages/domain/src/image-metadata.ts`). A picture it cannot read well enough to clean is refused.
25. **Routes live after the `#`, and there is no router or component library.** The demo is served as static files, where a path such as `/quotes/5` would not exist.
26. **Typed numbers follow US notation:** `1,200` is twelve hundred and `1,5` is one and a half. Money is shown in US dollars in both languages, formatted for `en-US` or `es-US`.
27. **The customer's view is built from a separate type** that has no field for cost or margin (`packages/domain/src/customer-document.ts`), so a screen cannot show them by mistake.
28. **A model proposes measures and code multiplies them.** It says "walls, 12 x 15, 8 high" and code gets 432. The numbers have to be in the contractor's notes; if not, the line is marked to confirm. A photo is never enough for a quantity.
29. **Units are not converted.** If the list charges for a deck by the square meter and the notes give feet, the contractor writes the quantity.
30. **Marks to confirm are saved with the line** and block sending like a missing price does. Writing a quantity, or saying it is right, removes the mark.
31. **Each company has a limit of calls per day and of dollars per month** over the last 24 hours and 30 days. The highest possible cost is reserved before calling and corrected afterwards. A call whose cost is unknown, such as a lost connection, keeps the whole reserve.
32. **Every call is recorded:** who, which quote, model, tokens, cost and result. The notes are not stored. The proposed lines are, so that a repeated request gets the same answer, and their reasons can quote a few words of the notes, just like the lines of the quote.
33. **The live model is Claude, through its official SDK,** in an entry point of its own (`@ai-quotes/ai/claude`) that the browser demo does not download. It uses [structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) and still validates everything. Photos go [before the text](https://platform.claude.com/docs/en/build-with-claude/vision). It is tested with sample responses written from the [API reference](https://platform.claude.com/docs/en/api/messages/create), and has not been run against the live service. The model and its prices are settings: they change more often than the code.
34. **A refused or failed call is not sent to another model.** The contractor is told, and writes the quote by hand or tries again.
35. **Accept what the customer saw, or nothing.** The app sends the total on screen with the acceptance, and the server compares it with its own. It decides nothing: it only stops an acceptance of an amount the customer was not shown.
36. **Optional items are left out of the total until the customer chooses them.** A quote needs at least one item that is not optional. An optional item without a price blocks sending like any other.
37. **Only the owner sends.** Employees prepare quotes, and can read the questions of customers.
38. **Links are bearer tokens after the `#`,** so they are not part of the address the server receives. Several can work at once: one per email, and any the owner makes. Turning them off affects all of them, and cancels the emails that wait.
39. **Wrong, expired and turned-off links look the same** from outside. Saying which would help someone who is guessing.
40. **A drawn name is stored as lines, not as a picture.** There is no file to decode, it stays sharp in the PDF, and it is checked like any other input.
41. **The PDF is written by hand.** A quote needs text, lines and one picture, and the same bytes have to come out in the browser and in Node, without dates or random ids inside. That is little code, against a library to download in the demo. The files are read back in the tests with [PDF.js](https://mozilla.github.io/pdf.js/), a program that is not ours.
42. **Logos are PNG or JPEG.** They are the two formats that go into a PDF without decoding a picture in the server; the app turns any other into PNG before uploading it. The picture of a sent version is kept, even if the company changes its logo.
43. **Emails are written down in the same transaction as what they are about,** and delivered later. A failed one is tried again after 10 minutes, up to 5 times. If the process stops right after sending, a customer could get the same email twice; the id of the message lets a mail service notice.
44. **The demo mailbox keeps what was written; a real install does not,** because the text has a working link.
45. **Sign-in is email and password, made by whoever installs.** There is no sign-up and no reset by email. Passwords are hashed with PBKDF2-HMAC-SHA256, 600,000 iterations, through Web Crypto, so there is no native dependency and the same code runs in both places. That figure is the one [OWASP recommends](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) [VERIFICAR: seen only in search results, the page could not be opened]. An email address is unique inside a company, so signing in looks in each one.
46. **Email goes through Resend's HTTP API, without its SDK.** It is one request. The message id is sent as the [idempotency key](https://resend.com/docs/dashboard/emails/idempotency-keys), so trying again after a lost answer does not send it twice while Resend remembers the key. The request and answers were written from the official SDK, `resend` 6.51.0.
47. **An install keeps files in a folder on its disk.** One machine is what a small business needs; the `FileStorage` port allows object storage later.
48. **The database user of an install owns its database and is not a superuser,** so row-level security also applies to the app's own connection. Backups are the exception: `pg_dump` has to run as a superuser to read every company.
49. **One Docker image; PostgreSQL apart.** The app listens only on the machine, behind a proxy that does HTTPS.
50. **The demo is published only after CI passes on `main`,** without the technical check page.
51. **Resetting the demo moves to a new database name** and removes the old one afterwards. Erasing in place waits for every tab to let go.
52. **A demo that cannot open its data says so.** A newer version's data is not touched; the screen offers to start over.
