# From the first call to a contractor who sends quotes

**English** · [Español](client-guide.es.md)

## 1. What to ask

| Ask | It decides |
|---|---|
| Can you send me your price list, as it is? | The first import. Without prices, there is nothing to quote |
| Three quotes that you already sent | The way they describe a job, and the comparison to know that the app gets it right |
| Which taxes do you charge? How much is the deposit? How long is a quote valid? | The settings of the company |
| Who writes quotes, and who may see costs and margins? | Owners and employees |
| Do you want to send emails from your domain? | The Resend account |
| Do you quote in English, Spanish or both? | The language of each quote |
| Which currency? | The one of the company. It is chosen before the first quote, because amounts are never converted |

## 2. From what they ask to where it goes

| The contractor asks for | It is | Where |
|---|---|---|
| Other prices, taxes, deposit, logo, validity | A setting | The app |
| Another trade | Another price list | The app: the assistant reads the names of *their* list |
| Other words in the emails | A text | `packages/api/src/mail-text.ts` |
| Other words in the quote or the PDF | A text | `packages/domain/src/document-text.ts` |
| Another unit, such as cubic yards | Small development | `unitSchema` in `packages/domain`, its names in both languages, and a migration |
| Another currency | A setting, before the first quote | The app, or `--currency` when it is [installed](install.md) |
| A currency that is not among the twelve | A line, if it has two decimals | `packages/domain/src/currency.ts` |
| To hear when a quote is accepted: CRM, chat, invoice | A connection | `onQuoteEvent` in `apps/server/src/install.ts` |
| Another email service or AI model | An adapter | `packages/adapters`, `packages/ai` |
| Taxes per line, payments, accounting | A project of its own | To be planned apart |

The type checker and the tests say what is missing after each change: `npm run check`.

## 3. The order that works

1. **Install it** on their server: [Installing for one business](install.md).
2. **Import the price list.** The app says which prices are doubtful. Solve them with the contractor.
3. **Repeat their three quotes** and compare the totals to the cent.
4. **Send one to yourself**: open the link on a phone, accept it, and look at the PDF.
5. **Connect the assistant** with its daily and monthly limits, and try it with ten real notes of theirs.
6. **Let them send the first real one** with you beside them.

## 4. Before they use it

- [ ] The three old quotes give the same total.
- [ ] An employee signs in, and sees neither costs nor margins.
- [ ] A reminder and an answer arrive by email from their domain.
- [ ] The [backup](install.md#back-up) runs every day, and it was restored once.
- [ ] They know that the acceptance is a record, not a certified signature.

## 5. How it grows

One installation holds several companies, kept apart by the database. Each company signs in to its own. What takes longer, the AI and the emails, waits outside the database.

| | With 1,000 quotes | With 10,000 quotes |
|---|---|---|
| First page of the list | 4 ms | 21 ms |
| Search | 8 ms | 25 ms |
| Totals of each status | 2 ms | 24 ms |
| Open one quote | 1 ms | 3 ms |

One company of that size, next to 20 others with 500 quotes each. With 100 people opening their list at the same moment, 95 of them had it in 0.3 s. Quotes that expire on the same day are closed 100 at a time, about half a second each time, so a customer who is accepting one never waits for the rest.

Measured with [`npm run load`](../tests/postgres/load.ts) on 2 cores of an Intel Xeon at 2.10 GHz and 8 GB, with PostgreSQL on the same machine. It measures the database, without the network and without the AI.
