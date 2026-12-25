/*
 * `npm run load`, with TEST_DATABASE_URL of a PostgreSQL that can create databases: how long the screens take with
 * thousands of quotes, and with 100 people at the same time. The program and the database share the machine.
 */
import { cpus, totalmem } from "node:os";
import {
  createCustomer,
  createQuote,
  createTenantDatabase,
  expireQuotes,
  getQuote,
  listQuotes,
  migrate,
  saveDraft,
  sendQuote,
  summarizeQuotes,
  type TenantTransaction,
} from "@ai-quotes/db";
import { openPostgres } from "@ai-quotes/db/postgres";
import { draftOf, listLine, newId, NOW, setUpCompany, type TestCompany } from "../../packages/db/test/support.ts";
import { createDatabase } from "./database.ts";

const OTHERS = 20;
const SIZES = [1_000, 10_000];
const PEOPLE = 100;
const EXPIRED_AT_ONCE = 100;
const ANY = { search: "", status: null, customerId: null };
const FIRST_PAGE = { limit: 50, offset: 0 };

const { url, drop } = await createDatabase();
const database = openPostgres({ connectionString: url, max: 10, onError: console.error });
await migrate(database);
const db = createTenantDatabase(database);

const at = (times: number[], share: number) => times.sort((a, b) => a - b)[Math.min(times.length - 1, Math.floor(times.length * share))] ?? 0;
const ms = (value: number) => `${value.toFixed(0).padStart(5)} ms`;
async function took(work: () => Promise<unknown>): Promise<number> {
  const from = performance.now();
  await work();
  return performance.now() - from;
}
async function show(name: string, work: () => Promise<unknown>, times = 20): Promise<void> {
  const all: number[] = [];
  for (let count = 0; count < times; count += 1) all.push(await took(work));
  console.log(`  ${name.padEnd(34)} middle ${ms(at(all, 0.5))}   slowest ${ms(at(all, 1))}`);
}

interface Loaded {
  readonly company: TestCompany;
  readonly customers: string[];
}
async function open(): Promise<Loaded> {
  const created = await setUpCompany(db);
  const customers = [created.customerId];
  await created.run(async (tx) => {
    for (let count = 0; count < 100; count += 1) {
      const id = newId();
      const name = `Customer ${String(count)}`;
      await createCustomer(tx, id, { name, email: `c${String(count)}@example.test`, phone: "555-0101", address: `${String(count)} Test Street`, notes: "" });
      customers.push(id);
    }
  });
  return { company: created, customers };
}
/** Writes quotes of 8 lines, ten at a time. Three of each four are sent. */
async function write({ company, customers }: Loaded, howMany: number): Promise<void> {
  let next = 0;
  const one = async (tx: TenantTransaction, number: number) => {
    const id = newId();
    const quote = await createQuote(tx, id, { customerId: customers[number % customers.length] ?? "", title: `Kitchen job ${String(number)}` }, company.actor);
    const lines = Array.from({ length: 8 }, () => listLine(company));
    const draft = await saveDraft(tx, id, quote.revision, draftOf(quote, { lines }), company.actor);
    if (number % 4 !== 0) await sendQuote(tx, id, { version: 1, revision: draft.revision }, company.actor);
  };
  await Promise.all(Array.from({ length: 10 }, async () => {
    while (next < howMany) {
      const number = (next += 1);
      await company.run((tx) => one(tx, number));
    }
  }));
}

try {
  console.log(`${String(cpus().length)} × ${cpus()[0]?.model.trim() ?? "CPU"}, ${String(Math.round(totalmem() / 2 ** 30))} GiB, with PostgreSQL on it\n`);
  const all: Loaded[] = [];
  for (let count = 0; count <= OTHERS; count += 1) all.push(await open());
  const [big, ...others] = all;
  if (big === undefined) throw new Error("No companies");
  for (const other of others) await write(other, 500);
  console.log(`${String(OTHERS)} companies with 500 quotes each, and one that grows:`);

  let written = 0;
  for (const size of SIZES) {
    const seconds = (await took(() => write(big, size - written))) / 1000;
    console.log(`\nWith ${size.toLocaleString("en-US")} quotes (${((size - written) / seconds).toFixed(0)} written per second)`);
    written = size;
    await database.transaction((tx) => tx.query("ANALYZE"));
    const inBig = <T>(work: (tx: TenantTransaction) => Promise<T>) => big.company.run(work);
    await show("First page of the list", () => inBig((tx) => listQuotes(tx, ANY, FIRST_PAGE)));
    await show("Last page", () => inBig((tx) => listQuotes(tx, ANY, { limit: 50, offset: size - 50 })));
    await show("Search for two words", () => inBig((tx) => listQuotes(tx, { ...ANY, search: "kitchen 99" }, FIRST_PAGE)));
    await show("The totals of each status", () => inBig(summarizeQuotes));
    const middle = await inBig((tx) => listQuotes(tx, ANY, { limit: 1, offset: size / 2 }));
    await show("Open one quote", () => inBig((tx) => getQuote(tx, middle.items[0]?.id ?? "")));
  }

  const each: number[] = [];
  const seconds = (await took(() => Promise.all(Array.from({ length: PEOPLE }, async (_, person) => {
    const { company } = all[person % all.length] ?? big;
    for (let round = 0; round < 5; round += 1) each.push(await took(() => company.run((tx) => listQuotes(tx, ANY, FIRST_PAGE))));
  })))) / 1000;
  console.log(`\n${String(PEOPLE)} people opening their list at once: middle ${ms(at(each, 0.5))}, 95 of each 100 in ${ms(at(each, 0.95))}, ${(each.length / seconds).toFixed(0)} lists per second`);

  const later = new Date(NOW.getTime() + 365 * 86_400_000);
  const pieces: number[] = [];
  let closed = 0;
  for (let count = EXPIRED_AT_ONCE; count === EXPIRED_AT_ONCE; closed += count) {
    pieces.push(await took(async () => (count = await big.company.run((tx) => expireQuotes(tx, later, EXPIRED_AT_ONCE)))));
  }
  console.log(`${closed.toLocaleString("en-US")} quotes that expire the same day: ${(pieces.reduce((sum, piece) => sum + piece, 0) / 1000).toFixed(0)} s, in pieces of ${ms(at(pieces, 0.5))}`);
} finally {
  await database.close();
  await drop();
}
