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
