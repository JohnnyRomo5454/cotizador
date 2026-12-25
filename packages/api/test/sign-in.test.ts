import { memoryFileStorage } from "@ai-quotes/adapters";
import {
  createCompany,
  createTenantDatabase,
  createUser,
  deactivateUser,
  listTenantIds,
  migrate,
  openPglite,
  setSignIn,
  type Database,
  type TenantDatabase,
} from "@ai-quotes/db";
import { tenantIdSchema, type CompanyInput } from "@ai-quotes/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp, hashPassword, verifyPassword, type AppDependencies } from "../src/index.ts";
import { DELIVERY } from "./support.ts";

const FIRST = tenantIdSchema.parse("aa000000-0000-4000-8000-000000000001");
const SECOND = tenantIdSchema.parse("aa000000-0000-4000-8000-000000000002");
const COMPANY: CompanyInput = { name: "First", locale: "en", currency: "USD", timeZone: "America/Chicago", validityDays: 30, taxes: [], deposit: null };
const OWNER = "bb000000-0000-4000-8000-000000000001";
const EMPLOYEE = "bb000000-0000-4000-8000-000000000002";
const OTHER = "bb000000-0000-4000-8000-000000000003";
const PASSWORD = "correct horse battery";

let salt = 0;
const randomBytes = (length: number) => {
  salt += 1;
  return new Uint8Array(length).fill(salt % 256);
};

let owner: Database;
let database: TenantDatabase;
let deps: AppDependencies;
let app: ReturnType<typeof createApp>;
let now = new Date("2026-05-10T15:00:00Z");

async function call(method: string, path: string, body?: unknown, token = "", address = "203.0.113.1") {
  const response = await app.request(
    `/api${path}`,
    { method, headers: { authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
    { clientAddress: address },
  );
  const text = await response.text();
  const json = (text.startsWith("{") ? JSON.parse(text) : {}) as { token?: string; user?: { role: string }; error?: { code: string } };
  return { status: response.status, ...json };
}
const signIn = (email: string, password = PASSWORD, address?: string) => call("POST", "/session", { email, password }, "", address);

beforeAll(async () => {
  owner = await openPglite();
  await migrate(owner);
  database = createTenantDatabase(owner);
  const passwordHash = await hashPassword(PASSWORD, randomBytes);
  const people = [
    [FIRST, OWNER, "owner", "owner@example.test"],
    [FIRST, EMPLOYEE, "employee", "crew@example.test"],
    [SECOND, OTHER, "owner", "other@example.test"],
  ] as const;
  for (const [tenantId, id, role, email] of people) {
    await database.withTenant(tenantId, async (tx) => {
      await createCompany(tx, COMPANY);
      await createUser(tx, { id, name: role, role });
      await setSignIn(tx, id, { email, passwordHash });
    });
  }
  let counter = 0;
  deps = {
    ...DELIVERY,
    database,
    files: memoryFileStorage(),
    now: () => now,
    newId: () => crypto.randomUUID(),
    randomBytes: (length) => {
      counter += 1;
      return new Uint8Array(length).fill(counter);
    },
    demoTenantId: null,
    passwordSignIn: { companies: () => listTenantIds(owner) },
    assistant: null,
    onUnexpectedError: (error) => {
      throw error;
    },
  };
});
afterAll(() => owner.close());
beforeEach(() => {
  now = new Date("2026-05-10T15:00:00Z");
  app = createApp(deps);
});

describe("signing in to a real install", () => {
  it("says how to get in", async () => {
    expect(await call("GET", "/session/options")).toMatchObject({ status: 200, demo: false, password: true });
    expect((await call("POST", "/session/demo", { role: "owner" })).status).toBe(404);
  });

  it("opens a session for the right company and role, however the address is typed", async () => {
    const answer = await signIn("  Owner@Example.TEST ");
    expect(answer).toMatchObject({ status: 201, user: { role: "owner" } });
    expect(answer.token?.startsWith(`${FIRST}.`)).toBe(true);
    expect((await call("GET", "/quotes", undefined, answer.token)).status).toBe(200);
    expect((await signIn("other@example.test")).token?.startsWith(`${SECOND}.`)).toBe(true);
    expect((await signIn("crew@example.test")).user?.role).toBe("employee");
  });

  it("ends the session after twelve hours and on signing out", async () => {
    const first = await signIn("owner@example.test");
    now = new Date("2026-05-11T03:00:00Z");
    expect((await call("GET", "/session", undefined, first.token)).status).toBe(401);
    const second = await signIn("owner@example.test");
    expect((await call("DELETE", "/session", undefined, second.token)).status).toBe(204);
    expect((await call("GET", "/session", undefined, second.token)).status).toBe(401);
  });

  it("answers the same for a wrong password and for someone who does not exist", async () => {
    const wrong = await signIn("owner@example.test", "not the password");
    const nobody = await signIn("nobody@example.test");
    expect(wrong).toMatchObject({ status: 401, error: { code: "wrong_sign_in" } });
    expect(nobody).toEqual(wrong);
  });

  it("refuses an address with characters that no address has", async () => {
    for (const email of ["owner\u0000@example.test", "\ud800", " "]) {
      expect(await signIn(email), JSON.stringify(email)).toMatchObject({ status: 400, error: { code: "invalid_input" } });
    }
  });

  it("stops one address after twenty wrong tries, even all at once, and no one else", async () => {
    const tries = await Promise.all(Array.from({ length: 25 }, () => signIn("nobody@example.test", "x", "198.51.100.7")));
    expect(tries.filter((each) => each.status === 429)).toHaveLength(5);
    expect((await signIn("owner@example.test", PASSWORD, "198.51.100.7")).status).toBe(429);
    expect((await signIn("owner@example.test", PASSWORD, "198.51.100.8")).status).toBe(201);
  });

  it("does not count the times someone did get in", async () => {
    for (let count = 0; count < 22; count += 1) expect((await signIn("owner@example.test")).status).toBe(201);
  });

  it("changes a password only for who knows the old one, and closes their other sessions", async () => {
    const [here, elsewhere] = [await signIn("other@example.test"), await signIn("other@example.test")];
    const change = (current: string, next: string) => call("PUT", "/session/password", { current, next }, here.token);
    expect(await change("not the password", "a much better one")).toMatchObject({ status: 403, error: { code: "wrong_password" } });
    expect(await change(PASSWORD, "short")).toMatchObject({ status: 400, error: { code: "invalid_input" } });
    expect((await call("GET", "/session", undefined, elsewhere.token)).status).toBe(200);

    const changed = await change(PASSWORD, "a much better one");
    expect(changed).toMatchObject({ status: 201, user: { role: "owner" } });
    for (const old of [here, elsewhere]) expect((await call("GET", "/session", undefined, old.token)).status).toBe(401);
    expect((await call("GET", "/session", undefined, changed.token)).status).toBe(200);
    expect((await signIn("other@example.test")).status).toBe(401);
    expect((await signIn("other@example.test", "a much better one")).status).toBe(201);
    expect((await call("PUT", "/session/password", { current: PASSWORD, next: "a much better one" })).status).toBe(401);
    // The same password as somebody else's: only theirs changed.
    expect((await signIn("owner@example.test")).status).toBe(201);
    await call("PUT", "/session/password", { current: "a much better one", next: PASSWORD }, changed.token);
  });

  it("keeps out someone whose account was turned off", async () => {
    const session = await signIn("crew@example.test");
    await database.withTenant(FIRST, (tx) => deactivateUser(tx, EMPLOYEE));
    expect((await call("GET", "/session", undefined, session.token)).status).toBe(401);
    expect((await signIn("crew@example.test")).status).toBe(401);
  });

  it("is not there unless the install turns it on", async () => {
    const { passwordSignIn: _, ...without } = deps;
    app = createApp({ ...without, demoTenantId: FIRST });
    expect((await signIn("owner@example.test")).status).toBe(404);
  });
});

describe("a stored password", () => {
  it("is a salted hash that only the password matches", async () => {
    const [first, second] = [await hashPassword(PASSWORD, randomBytes), await hashPassword(PASSWORD, randomBytes)];
    expect(first).not.toBe(second);
    expect(first).toMatch(/^pbkdf2-sha256\$600000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(await verifyPassword(PASSWORD, first)).toBe(true);
    expect(await verifyPassword(`${PASSWORD} `, first)).toBe(false);
    // The same letters typed as other bytes.
    expect(await verifyPassword("é".normalize("NFD"), await hashPassword("é", randomBytes))).toBe(true);
  });

  it("is refused when it is not one of ours or asks for absurd work", async () => {
    expect(await verifyPassword(PASSWORD, "plain text")).toBe(false);
    expect(await verifyPassword(PASSWORD, `pbkdf2-sha256$99999999$${"0".repeat(32)}$${"0".repeat(64)}`)).toBe(false);
  });
});
