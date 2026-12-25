/** The setup command, on the database the tests always have. `tests/postgres` runs it on a real server. */
import { createTenantDatabase, findSignIn, getCompany, listTenantIds, listUsers, migrate, openPglite, type Database } from "@ai-quotes/db";
import { verifyPassword } from "@ai-quotes/api";
import { tenantIdSchema, type TenantId } from "@ai-quotes/domain";
import { afterAll, beforeAll, expect, it } from "vitest";
import { runSetup } from "../apps/server/src/setup.ts";

let database: Database;
let counter = 0;

const setup = (password: string, ...args: string[]) =>
  runSetup(args, {
    database,
    password: () => Promise.resolve(password),
    newId: () => {
      counter += 1;
      return `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`;
    },
    randomBytes: (length) => new Uint8Array(length).fill(7),
  });

beforeAll(async () => {
  database = await openPglite();
  await migrate(database);
  await setup("first password", "create-company", "--name", "Maple Test", "--time-zone", "America/Chicago", "--owner", "Jo", "--email", "jo@example.test");
});
afterAll(() => database.close());

it("lets someone who was turned off come back with the same address, as the same person", async () => {
  const [tenantId] = await listTenantIds(database);
  if (tenantId === undefined) throw new Error("There is no company.");
  const inCompany = createTenantDatabase(database);
  const signIn = () => inCompany.withTenant(tenantId, (tx) => findSignIn(tx, "jo@example.test"));
  const before = await signIn();

  await setup("", "turn-off", "--email", "jo@example.test");
  expect(await signIn()).toBeNull();
  await expect(setup("", "turn-off", "--email", "jo@example.test")).rejects.toThrow("Nobody");

  await setup("second password", "add-user", "--role", "employee", "--owner", "Jo Again", "--email", "Jo@Example.test");
  const after = await signIn();
  expect(after?.id).toBe(before?.id);
  expect(await verifyPassword("second password", after?.passwordHash ?? "")).toBe(true);
  expect(await verifyPassword("first password", after?.passwordHash ?? "")).toBe(false);
  // The role is the new one, not the one they had.
  expect(await inCompany.withTenant(tenantId, (tx) => listUsers(tx, "owner"))).toEqual([]);
  expect(await inCompany.withTenant(tenantId, (tx) => listUsers(tx, "employee"))).toMatchObject([{ name: "Jo Again" }]);

  await expect(setup("third password", "add-user", "--role", "owner", "--owner", "Jo", "--email", "jo@example.test")).rejects.toThrow("already signs in");
});

it("quotes in US dollars unless another currency is asked for", async () => {
  const company = (currency: string[]) =>
    setup("first password", "create-company", "--name", "Other", "--time-zone", "America/Toronto", "--owner", "Al", "--email", "al@example.test", ...currency);
  const currencyOf = (tenantId: TenantId | undefined) => {
    if (tenantId === undefined) throw new Error("There is no company.");
    return createTenantDatabase(database).withTenant(tenantId, async (tx) => (await getCompany(tx)).currency);
  };
  const [first] = await listTenantIds(database);
  expect(await currencyOf(first)).toBe("USD");
  await expect(company(["--currency", "XYZ"])).rejects.toThrow("--currency");
  const id = /[0-9a-f-]{36}/.exec(await company(["--currency", "cad"]))?.[0];
  expect(await currencyOf(tenantIdSchema.parse(id))).toBe("CAD");
});
