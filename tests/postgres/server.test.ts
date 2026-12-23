/** A real install, started the way `npm start` starts it, on a real PostgreSQL. */
import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readConfig } from "../../apps/server/src/config.ts";
import { openDatabase, startInstall } from "../../apps/server/src/install.ts";
import type { RunningServer } from "../../apps/server/src/server.ts";
import { runSetup } from "../../apps/server/src/setup.ts";
import resend from "../../packages/adapters/test/fixtures/resend.json" with { type: "json" };
import { createDatabase } from "./database.ts";

const PASSWORD = "correct horse battery";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPgTQ7BihiGlgQAFCUxAYgY2aMAAAAASUVORK5CYII=",
  "base64",
);
const run = promisify(execFile);

const logged: string[] = [];
const log = { info: (message: string) => logged.push(message), error: (message: string) => logged.push(message) };
const sent: { key: string | null; body: { to: string[]; from: string; text: string } }[] = [];

let folder: string;
let database: Awaited<ReturnType<typeof createDatabase>>;
let env: Record<string, string>;
let server: RunningServer;
const extra: (() => Promise<void>)[] = [];

const network = globalThis.fetch;

async function setup(...args: string[]): Promise<string> {
  const opened = await openDatabase(readConfig(env), log);
  try {
    return await runSetup(args, {
      database: opened,
      password: () => Promise.resolve(PASSWORD),
      newId: () => crypto.randomUUID(),
      randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
    });
  } finally {
    await opened.close();
  }
}

interface Answer {
  readonly status: number;
  readonly json: Record<string, unknown>;
  readonly bytes: Uint8Array;
}
async function call(method: string, path: string, token = "", body?: unknown, origin = server.origin): Promise<Answer> {
  const response = await network(`${origin}/api${path}`, {
    method,
    headers: token === "" ? {} : { authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: body instanceof Uint8Array ? new Uint8Array(body) : JSON.stringify(body) }),
  });
  const bytes = new Uint8Array(await response.arrayBuffer());
  const isJson = response.headers.get("content-type")?.includes("application/json") === true;
  const json = isJson ? (JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>) : {};
  return { status: response.status, json, bytes };
}
const signIn = async (email: string) => {
  const answer = await call("POST", "/session", "", { email, password: PASSWORD });
  expect(answer.status).toBe(201);
  return String(answer.json["token"]);
};
const idOf = (answer: Answer, key: string) => (answer.json[key] as { id: string }).id;

/** A quote for $100.00, sent by email, and the token of the link in that email. */
async function sendQuote(session: string) {
  const customer = await call("POST", "/customers", session, { name: "Ana Núñez", email: "ana@example.test" });
  const created = await call("POST", "/quotes", session, { customerId: idOf(customer, "customer"), title: "Porch" });
  const id = idOf(created, "quote");
  const line = {
    id: crypto.randomUUID(), priceItemId: null, description: "Work", unit: "each",
    quantityThousandths: 1000, unitPriceCents: 10_000,
  };
  const draft = {
    customerId: idOf(customer, "customer"), title: "Porch", notes: "", privateNotes: "", validityDays: 30,
    locale: "en", discount: null, deposit: null, taxes: [], lines: [line],
  };
  const saved = await call("PUT", `/quotes/${id}/draft`, session, { revision: 1, draft });
  expect(saved.status).toBe(200);
  const body = { version: 1, revision: (saved.json["quote"] as { revision: number }).revision, email: true, remind: false };
  const before = sent.length;
  const both = await Promise.all([1, 2].map(() => call("POST", `/quotes/${id}/send`, session, body)));
  expect(both.map((each) => each.status)).toEqual([200, 200]);
  await vi.waitFor(() => {
    expect(sent.length).toBe(before + 1);
  });
  const token = /#\/q\/(\S+)/.exec(sent.at(-1)?.body.text ?? "")?.[1] ?? "";
  return { id, token };
}

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "ai-quotes-install-"));
  database = await createDatabase();
  env = {
    DATABASE_URL: database.url,
    FILES_DIR: join(folder, "files"),
    PUBLIC_URL: "https://quotes.example.test",
    PORT: "0",
    RESEND_API_KEY: "test-key",
    MAIL_FROM: "quotes@example.test",
  };
  // The mail service is the only thing outside: it answers with its fixture.
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (url !== "https://api.resend.com/emails") return network(url, init);
    const headers = new Headers(init.headers);
    sent.push({ key: headers.get("idempotency-key"), body: JSON.parse(init.body as string) as (typeof sent)[number]["body"] });
    return Promise.resolve(Response.json(resend.accepted.body, { status: resend.accepted.status }));
  });
  await setup("create-company", "--name", "Maple Test", "--time-zone", "America/Chicago", "--owner", "Jo", "--email", "owner@example.test");
  await setup("add-user", "--role", "employee", "--owner", "Sam", "--email", "crew@example.test");
  server = await startInstall(readConfig(env), log);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await server.close();
  for (const stop of extra) await stop();
  await database.drop();
  await rm(folder, { recursive: true, force: true });
});

describe("the setup command", () => {
  it("refuses what it cannot do, and says why", async () => {
    const owner = ["--owner", "X", "--email", "owner@example.test"];
    await expect(setup("add-user", "--role", "owner", ...owner)).rejects.toThrow("already signs in");
    await expect(setup("add-user", "--role", "boss", ...owner)).rejects.toThrow("--role");
    await expect(setup("create-company", "--name", "X", "--time-zone", "Nowhere/City", ...owner)).rejects.toThrow("--time-zone");
    await expect(setup("set-password", "--email", "nobody@example.test")).rejects.toThrow("Nobody");
    await expect(setup("delete-everything")).rejects.toThrow("Usage:");
    await expect(setup("turn-off", "--email", "a@example.test", "--password", "x")).rejects.toThrow("Usage:");
  });
});

describe("the web app as the server gives it", () => {
  it("serves the app, told that its backend is this server, with security headers", async () => {
    const page = await network(`${server.origin}/`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<meta name="ai-quotes-backend" content="server" />');
    expect(page.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(page.headers.get("x-content-type-options")).toBe("nosniff");
    expect(page.headers.get("referrer-policy")).toBe("no-referrer");
    expect(page.headers.get("strict-transport-security")).toContain("max-age=");
    const asset = /src="\.\/(assets\/[^"]+\.js)"/.exec(await (await network(`${server.origin}/index.html`)).text())?.[1] ?? "";
    const script = await network(`${server.origin}/${asset}`);
    expect(script.headers.get("content-encoding")).toBe("gzip");
    expect(script.headers.get("cache-control")).toContain("immutable");
  });

  it("serves nothing else", async () => {
    for (const path of ["/backend-check.html", "/.env", "/..%2f..%2fpackage.json", "/assets/", "/quotes"]) {
      expect((await network(`${server.origin}${path}`)).status, path).toBe(404);
    }
  });
});

describe("an install", () => {
  it("has no demo and no demo mailbox, and keeps everyone without a session out", async () => {
    expect((await call("GET", "/session/options")).json).toEqual({ demo: false, password: true });
    expect((await call("POST", "/session/demo", "", { role: "owner" })).status).toBe(404);
    expect((await call("GET", "/quotes")).status).toBe(401);
    expect((await call("GET", "/mailbox", await signIn("owner@example.test"))).status).toBe(404);
  });

  it("goes from a quote to one acceptance, however many requests arrive at once, and survives a restart", async () => {
    const session = await signIn("owner@example.test");
    expect((await call("PUT", "/company/logo", session, new Uint8Array(PNG))).status).toBe(204);
    const { id, token } = await sendQuote(session);
    expect(sent.at(-1)?.body).toMatchObject({ to: ["ana@example.test"], from: "Maple Test <quotes@example.test>" });
    expect(sent.at(-1)?.body.text).toContain("https://quotes.example.test/#/q/");
    expect(sent.at(-1)?.key).toMatch(/^[0-9a-f-]{36}$/);

    const accept = { chosenLineIds: [], totalCents: 10_000, signerName: "Ana Núñez", signature: null };
    const answers = await Promise.all([
      ...Array.from({ length: 8 }, () => call("POST", "/public/quote/accept", token, accept)),
      call("POST", "/public/quote/decline", token, { reason: "Too much" }),
    ]);
    const state = (await call("GET", "/public/quote", token)).json["quote"] as { state: string };
    const history = (await call("GET", `/quotes/${id}/history`, session)).json["history"] as { type: string }[];
    const ends = history.filter((entry) => entry.type === "accepted" || entry.type === "declined");
    expect(ends.map((entry) => entry.type)).toEqual([state.state]);
    expect(answers.filter((answer) => answer.status === 500)).toEqual([]);

    const pdf = await call("POST", "/public/quote/pdf", token, { chosenLineIds: [] });
    await server.close();
    server = await startInstall(readConfig(env), log);
    expect((await call("GET", "/session", session)).status).toBe(200);
    expect((await call("GET", "/public/quote/logo", token)).bytes).toEqual(new Uint8Array(PNG));
    expect((await call("POST", "/public/quote/pdf", token, { chosenLineIds: [] })).bytes).toEqual(pdf.bytes);
    expect(await readdir(join(folder, "files"))).toHaveLength(1);
  });

  it("asks twenty questions at most, even when they all arrive together", async () => {
    const { token } = await sendQuote(await signIn("owner@example.test"));
    const asked = await Promise.all(
      Array.from({ length: 30 }, (_, index) =>
        call("POST", "/public/quote/questions", token, { id: crypto.randomUUID(), text: `Question ${String(index)}` }),
      ),
    );
    expect(asked.filter((each) => each.status === 200)).toHaveLength(20);
    expect(asked.filter((each) => each.status === 422)).toHaveLength(10);
  });

  it("numbers quotes made at the same moment without repeating one", async () => {
    const session = await signIn("owner@example.test");
    const customer = idOf(await call("POST", "/customers", session, { name: "Bo" }), "customer");
    const made = await Promise.all(
      Array.from({ length: 10 }, () => call("POST", "/quotes", session, { customerId: customer, title: "Job" })),
    );
    const numbers = made.map((each) => (each.json["quote"] as { number: number }).number);
    expect(new Set(numbers).size).toBe(10);
  });

  it("keeps a second company out of the first one, with a database user that is not a superuser", async () => {
    await setup("create-company", "--name", "Other", "--time-zone", "America/Chicago", "--owner", "Al", "--email", "al@example.test");
    const mine = await signIn("owner@example.test");
    const theirs = await signIn("al@example.test");
    const { id } = await sendQuote(mine);
    expect((await call("GET", `/quotes/${id}`, theirs)).status).toBe(404);
    expect((await call("GET", "/quotes", theirs)).json["total"]).toBe(0);
    expect((await call("GET", "/customers", theirs)).json["total"]).toBe(0);
    await expect(setup("turn-off", "--email", "crew@example.test")).rejects.toThrow("--company");
  });

  it("limits how much one address may ask", async () => {
    const small = await startInstall(readConfig({ ...env, REQUESTS_PER_MINUTE: "3" }), log);
    extra.push(() => small.close());
    const statuses: number[] = [];
    for (let count = 0; count < 5; count += 1) {
      statuses.push((await call("GET", "/health", "", undefined, small.origin)).status);
    }
    // A new minute may start in between, but never more than once.
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThanOrEqual(1);
    expect(statuses[0]).toBe(200);
    expect((await network(`${small.origin}/`)).status).toBe(200);
  });

  it("is restored whole from the backup the guide describes", async () => {
    const session = await signIn("owner@example.test");
    const before = (await call("GET", "/quotes", session)).json["total"];
    const admin = new URL(String(process.env["TEST_DATABASE_URL"]));
    const source = new URL(database.url);
    const copy = await createDatabase();
    const target = new URL(copy.url);
    const dump = join(folder, "quotes.dump");
    // As the superuser: any other user is stopped by row-level security.
    admin.pathname = source.pathname;
    await run("pg_dump", ["--format=custom", `--file=${dump}`, `--dbname=${admin.href}`]);
    admin.pathname = target.pathname;
    await run("pg_restore", ["--exit-on-error", `--dbname=${admin.href}`, dump]);

    const restored = await startInstall(readConfig({ ...env, DATABASE_URL: copy.url }), log);
    extra.push(async () => {
      await restored.close();
      await copy.drop();
    });
    const answer = await call("POST", "/session", "", { email: "owner@example.test", password: PASSWORD }, restored.origin);
    expect((await call("GET", "/quotes", String(answer.json["token"]), undefined, restored.origin)).json["total"]).toBe(before);
  });

  it("logs no address, key or password", () => {
    expect(logged.join("\n")).not.toMatch(/@example\.test|test-key|correct horse/);
  });
});
