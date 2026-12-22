import { tenantIdSchema, type TenantId } from "@ai-quotes/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTenantDatabase,
  insertCustomer,
  listCustomers,
  migrate,
  openPglite,
  type Database,
} from "../src/index.ts";

const COMPANY_A = tenantIdSchema.parse("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
const COMPANY_B = tenantIdSchema.parse("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
const ANA = { id: "11111111-1111-4111-8111-111111111111", name: "Ana Tester" };
const BOB = { id: "22222222-2222-4222-8222-222222222222", name: "Bob Tester" };

let database: Database;
beforeAll(async () => {
  database = await openPglite();
  await migrate(database);
  const tenants = createTenantDatabase(database);
  await insertCustomer(tenants, COMPANY_A, ANA);
  await insertCustomer(tenants, COMPANY_B, BOB);
});
afterAll(() => database.close());

describe("tenant isolation in the database", () => {
  it("shows each company only its own rows", async () => {
    const tenants = createTenantDatabase(database);
    expect(await listCustomers(tenants, COMPANY_A)).toEqual([ANA]);
    expect(await listCustomers(tenants, COMPANY_B)).toEqual([BOB]);
  });

  it("refuses to write a row for another company", async () => {
    const tenants = createTenantDatabase(database);
    const write = tenants.withTenant(COMPANY_A, (tx) =>
      tx.query("INSERT INTO customer (tenant_id, id, name) VALUES ($1, $2, 'Intruder')", [
        COMPANY_B,
        "33333333-3333-4333-8333-333333333333",
      ]),
    );
    await expect(write).rejects.toMatchObject({ code: "42501" });
  });

  it("cannot change or delete another company's rows", async () => {
    const tenants = createTenantDatabase(database);
    const touched = await tenants.withTenant(COMPANY_A, async (tx) => [
      ...(await tx.query("UPDATE customer SET name = 'X' WHERE id = $1 RETURNING id", [BOB.id])),
      ...(await tx.query("DELETE FROM customer WHERE id = $1 RETURNING id", [BOB.id])),
    ]);
    expect(touched).toEqual([]);
    expect(await listCustomers(tenants, COMPANY_B)).toEqual([BOB]);
  });

  it("shows nothing to the application role when no company is set", async () => {
    const rows = await database.transaction(async (tx) => {
      await tx.query("SET LOCAL ROLE ai_quotes_app");
      return tx.query("SELECT * FROM customer");
    });
    expect(rows).toEqual([]);
  });

  it("does not run anything without a valid company id", async () => {
    let ran = false;
    const attempt = createTenantDatabase(database).withTenant("" as TenantId, () => {
      ran = true;
      return Promise.resolve();
    });
    await expect(attempt).rejects.toThrow();
    expect(ran).toBe(false);
  });

  it("keeps companies apart when requests overlap", async () => {
    const tenants = createTenantDatabase(database);
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        listCustomers(tenants, index % 2 === 0 ? COMPANY_A : COMPANY_B),
      ),
    );
    results.forEach((rows, index) => {
      expect(rows).toEqual([index % 2 === 0 ? ANA : BOB]);
    });
  });
});

describe("migrate", () => {
  it("can run again without losing data", async () => {
    await migrate(database);
    expect(await listCustomers(createTenantDatabase(database), COMPANY_A)).toEqual([ANA]);
  });
});
