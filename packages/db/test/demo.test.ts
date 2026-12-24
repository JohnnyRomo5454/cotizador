import { calendarDateIn, tenantIdSchema, transition, type QuoteState } from "@ai-quotes/domain";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  createTenantDatabase,
  DEMO_TENANT_ID,
  listCustomers,
  listPriceItems,
  listQuotes,
  migrate,
  openPglite,
  seedDemo,
  type Database,
  type TenantDatabase,
} from "../src/index.ts";
import { DEMO_COMPANY, DEMO_PRICES, DEMO_QUOTES } from "../src/demo-data.ts";
import { DEMO_SPANISH } from "../src/demo-data-es.ts";
import { newId, NOW } from "./support.ts";

const PAGE = { limit: 100, offset: 0 };
let database: Database;
let db: TenantDatabase;
beforeAll(async () => {
  database = await openPglite();
  await migrate(database);
  db = createTenantDatabase(database);
  // Two tabs opening the demo at the same time.
  await Promise.all([seedDemo(db, { now: NOW, newId }), seedDemo(db, { now: NOW, newId })]);
});
afterAll(() => database.close());

it("creates one sample company with about 60 prices and 12 quotes in every status", async () => {
  await db.withTenant(DEMO_TENANT_ID, async (tx) => {
    const quotes = await listQuotes(tx, { search: "", status: null, customerId: null }, PAGE);
    const count = (status: string) => quotes.items.filter((quote) => quote.status === status).length;
    expect(quotes.total).toBe(12);
    expect(["draft", "sent", "viewed", "accepted", "declined", "expired"].map(count)).toEqual([3, 2, 2, 3, 1, 1]);
    expect((await listPriceItems(tx, { search: "", archived: false }, PAGE)).total).toBe(60);
  });
});

it("uses only invented contact details", async () => {
  await db.withTenant(DEMO_TENANT_ID, async (tx) => {
    const { items } = await listCustomers(tx, { search: "", archived: false }, PAGE);
    expect(items).toHaveLength(8);
    for (const customer of items) {
      expect(customer.email ?? "x@example.test").toMatch(/\.test$/);
      expect(customer.phone).toMatch(/^555-01\d\d$/);
    }
  });
});

const MS_PER_DAY = 86_400_000;

// Late on 22 December in Chicago. Counting back from here crosses the end of
// summer time, which once left the "expired" sample still valid.
it("can be created in the hour that summer time used to break", async () => {
  const tenantId = tenantIdSchema.parse("de300000-0000-4000-8000-000000000002");
  await seedDemo(db, { now: new Date("2026-12-23T05:30:00Z"), newId, tenantId });
  await db.withTenant(tenantId, async (tx) => {
    const { total } = await listQuotes(tx, { search: "", status: "expired", customerId: null }, PAGE);
    expect(total).toBe(1);
  });
});

it("has stories that can happen whenever the demo is opened, all year round", () => {
  const impossible = new Set<string>();
  const start = Date.parse("2027-01-01T00:00:00Z");
  // The same instants come up again and again, and reading a time zone is slow.
  const dates = new Map<number, string>();
  const dateOf = (instant: number) => {
    const known = dates.get(instant) ?? calendarDateIn(DEMO_COMPANY.timeZone, new Date(instant));
    dates.set(instant, known);
    return known;
  };
  for (let day = 0; day < 730; day += 1) {
    // Around midnight in Chicago, winter and summer, and in the middle of the day.
    for (const hour of [4.5, 5.5, 6.5, 18]) {
      const now = start + day * MS_PER_DAY + hour * 3_600_000;
      for (const sample of DEMO_QUOTES) {
        let state: QuoteState = { status: "draft", version: 1, validUntil: null };
        for (const [type, daysAgo] of sample.story) {
          const today = dateOf(now - daysAgo * MS_PER_DAY);
          const version = state.version;
          const result = transition(
            state,
            type === "send"
              ? { type, version, today, validityDays: DEMO_COMPANY.validityDays, issues: [] }
              : { type, version, today },
          );
          if (result.outcome === "rejected") {
            impossible.add(`${sample.title}: ${type} is ${result.reason} at ${new Date(now).toISOString()}`);
            break;
          }
          state = result.state;
        }
      }
    }
  }
  expect([...impossible].slice(0, 3)).toEqual([]);
});

it("has every word of the sample data in Spanish, without repeating a price", () => {
  const texts = [
    ...DEMO_COMPANY.taxes.map((tax) => tax.name),
    ...Object.entries(DEMO_PRICES).flatMap(([category, items]) => [category, ...items.map(([name]) => name)]),
    ...DEMO_QUOTES.flatMap(({ title, notes, privateNotes, question, lines }) => [title, notes, privateNotes, question, ...lines.map(([name]) => name)]),
  ].filter((text) => text !== undefined);
  expect(texts.filter((text) => DEMO_SPANISH[text] === undefined)).toEqual([]);
  expect(Object.keys(DEMO_SPANISH).filter((text) => !texts.includes(text))).toEqual([]);
  const names = Object.values(DEMO_PRICES).flatMap((items) => items.map(([name]) => DEMO_SPANISH[name]));
  expect(new Set(names).size).toBe(names.length);
});

it("creates the same company in Spanish, with the same totals", async () => {
  const tenantId = tenantIdSchema.parse("de300000-0000-4000-8000-000000000003");
  await seedDemo(db, { now: NOW, newId, tenantId, locale: "es" });
  const read = (id: typeof tenantId) => db.withTenant(id, (tx) => listQuotes(tx, { search: "", status: null, customerId: null }, PAGE));
  const [english, spanish] = [await read(DEMO_TENANT_ID), await read(tenantId)];
  const facts = ({ items }: typeof english) => items.map(({ number, status, totalCents }) => ({ number, status, totalCents }));
  expect(facts(spanish)).toEqual(facts(english));
  expect(spanish.items.map((quote) => quote.title)).toContain("Remodelación del baño");
});
