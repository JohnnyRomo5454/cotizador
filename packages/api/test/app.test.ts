import { memoryFileStorage } from "@ai-quotes/adapters";
import { demoModel } from "@ai-quotes/ai";
import {
  changeQuote,
  createTenantDatabase,
  DEMO_TENANT_ID,
  listQuotes,
  migrate,
  openPglite,
  seedDemo,
  type Database,
  type TenantDatabase,
} from "@ai-quotes/db";
import { tenantIdSchema, type TenantId } from "@ai-quotes/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp } from "../src/index.ts";
import { DELIVERY } from "./support.ts";

const OTHER_COMPANY = tenantIdSchema.parse("de300000-0000-4000-8000-000000000002");
const START = new Date("2026-05-10T15:00:00Z");

let counter = 0;
const newId = () => {
  counter += 1;
  return `00000000-0000-4000-8000-${counter.toString(16).padStart(12, "0")}`;
};
const randomBytes = (length: number) => {
  counter += 1;
  return new Uint8Array(new BigUint64Array(length / 8).fill(BigInt(counter)).buffer);
};

let owner: Database;
let database: TenantDatabase;
let now = START;
const files = memoryFileStorage();
const unexpected: unknown[] = [];

function appFor(demoTenantId: TenantId | null, overrides: Partial<Parameters<typeof createApp>[0]> = {}) {
  return createApp({
    ...DELIVERY,
    database,
    files,
    now: () => now,
    newId,
    randomBytes,
    demoTenantId,
    assistant: { model: demoModel, limits: { callsPerDay: 1_000, microsPerMonth: 0 } },
    onUnexpectedError: (error) => unexpected.push(error),
    ...overrides,
  });
}

type App = ReturnType<typeof createApp>;
interface Answer {
  readonly status: number;
  readonly body: Record<string, unknown>;
  readonly text: string;
}

async function call(app: App, token: string | null, method: string, path: string, body?: unknown): Promise<Answer> {
  const response = await app.request(`/api${path}`, {
    method,
    headers: token === null ? {} : { authorization: `Bearer ${token}` },
    ...(body === undefined
      ? {}
      : { body: typeof body === "string" ? body : body instanceof Uint8Array ? new Uint8Array(body) : JSON.stringify(body) }),
  });
  const text = await response.text();
  const isJson = response.headers.get("content-type")?.startsWith("application/json") === true;
  return { status: response.status, body: isJson ? (JSON.parse(text) as Answer["body"]) : {}, text };
}

async function signIn(app: App, role: "owner" | "employee"): Promise<string> {
  return z.object({ token: z.string() }).parse((await call(app, null, "POST", "/session/demo", { role })).body).token;
}

let app: App;
let tokens: { owner: string; employee: string; foreign: string };
beforeAll(async () => {
  owner = await openPglite();
  await migrate(owner);
  database = createTenantDatabase(owner);
  await seedDemo(database, { now: START, newId });
  await seedDemo(database, { now: START, newId, tenantId: OTHER_COMPANY });
  app = appFor(DEMO_TENANT_ID);
  tokens = {
    owner: await signIn(app, "owner"),
    employee: await signIn(app, "employee"),
    foreign: await signIn(appFor(OTHER_COMPANY), "owner"),
  };
});
afterAll(() => owner.close());

const record = z.looseObject({ id: z.string(), revision: z.number() });
const firstOf = async (path: string) =>
  z.object({ items: z.array(z.looseObject({ id: z.string() })).min(1) }).parse(
    (await call(app, tokens.owner, "GET", path)).body,
  ).items[0]?.id ?? "";

const CUSTOMER = { name: "New Customer" };
/** The smallest file with the structure of a JPEG: its data, and the end. */
const JPEG = Uint8Array.of(0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9);
const PRICE_ITEM = { name: "New item", unit: "each", unitPriceCents: 100, unitCostCents: 40 };

/** Ids that exist in the demo company. Created once per use so cases do not affect each other. */
const make = {
  customer: async () => record.parse((await call(app, tokens.owner, "POST", "/customers", CUSTOMER)).body["customer"]),
  priceItem: async () =>
    record.parse(
      (await call(app, tokens.owner, "POST", "/price-items", { ...PRICE_ITEM, name: `Item ${newId()}` })).body["priceItem"],
    ),
  quote: async () => {
    const customerId = (await make.customer()).id;
    const answer = await call(app, tokens.owner, "POST", "/quotes", { customerId, title: "Job" });
    return record.extend({ customerId: z.string() }).parse(answer.body["quote"]);
  },
  /** A quote with one line of $1, ready to be sent. */
  ready: async () => {
    const { id, customerId } = await make.quote();
    const line = { id: newId(), description: "Job", unit: "each", quantityThousandths: 1000, unitPriceCents: 100 };
    const answer = await call(app, tokens.owner, "PUT", `/quotes/${id}/draft`, { revision: 1, draft: draft(customerId, [line]) });
    return record.parse(answer.body["quote"]);
  },
  sent: async () => {
    const { id, revision } = await make.ready();
    const body = { version: 1, revision, email: false, remind: false };
    const answer = await call(app, tokens.owner, "POST", `/quotes/${id}/send`, body);
    return { id, token: String(answer.body["url"]).split("/q/")[1] ?? "" };
  },
  question: async () => {
    const { id, token } = await make.sent();
    const questionId = newId();
    expect((await call(app, token, "POST", "/public/quote/questions", { id: questionId, text: "When?" })).status).toBe(200);
    return { id, questionId };
  },
  photo: async () => {
    const quoteId = (await make.quote()).id;
    const path = `/quotes/${quoteId}/attachments/${newId()}`;
    expect((await call(app, tokens.owner, "PUT", path, JPEG)).status).toBe(200);
    return { quoteId, path };
  },
};
const draft = (customerId: string, lines: unknown[] = []) => ({
  customerId, title: "Job", notes: "", privateNotes: "", validityDays: 30, discount: null, taxes: [], deposit: null, lines,
});
const COMPANY = {
  name: "Maple Harbor Renovations", locale: "es", currency: "USD", timeZone: "America/Chicago", validityDays: 15, taxes: [], deposit: null,
};

interface RouteCase {
  readonly route: string;
  /** Status for the owner. */
  readonly ok: number;
  readonly employee: number;
  /** Status for the owner of another company who knows the ids. */
  readonly foreign: number;
  /** A body that must be refused with 400, when the route takes one. */
  readonly bad?: unknown;
  readonly prepare: () => Promise<{ path: string; body?: unknown }> | { path: string; body?: unknown };
}

const ROUTES: readonly RouteCase[] = [
  { route: "GET /company", ok: 200, employee: 200, foreign: 200, prepare: () => ({ path: "/company" }) },
  {
    route: "PUT /company", ok: 200, employee: 403, foreign: 200, bad: { revision: 1 },
    // Each company edits its own settings, so `sendTo` fills in the caller's revision.
    prepare: () => ({ path: "/company", body: {} }),
  },
  { route: "GET /customers", ok: 200, employee: 200, foreign: 200, prepare: () => ({ path: "/customers" }) },
  { route: "POST /customers", ok: 201, employee: 201, foreign: 201, bad: { name: "" }, prepare: () => ({ path: "/customers", body: CUSTOMER }) },
  { route: "GET /customers/:id", ok: 200, employee: 200, foreign: 404, prepare: async () => ({ path: `/customers/${(await make.customer()).id}` }) },
  {
    route: "PUT /customers/:id", ok: 200, employee: 200, foreign: 404, bad: { revision: 0, customer: CUSTOMER },
    prepare: async () => ({ path: `/customers/${(await make.customer()).id}`, body: { revision: 1, customer: CUSTOMER } }),
  },
  {
    route: "PUT /customers/:id/archived", ok: 200, employee: 200, foreign: 404, bad: { revision: 1, archived: "yes" },
    prepare: async () => ({ path: `/customers/${(await make.customer()).id}/archived`, body: { revision: 1, archived: true } }),
  },
  { route: "GET /price-items", ok: 200, employee: 200, foreign: 200, prepare: () => ({ path: "/price-items" }) },
  {
    route: "POST /price-items", ok: 201, employee: 403, foreign: 201, bad: { ...PRICE_ITEM, unitPriceCents: 1.5 },
    prepare: () => ({ path: "/price-items", body: { ...PRICE_ITEM, name: `Item ${newId()}` } }),
  },
  { route: "POST /price-items/import/preview", ok: 200, employee: 403, foreign: 200, bad: { csv: 1 }, prepare: () => ({ path: "/price-items/import/preview", body: { csv: "name,unit,price\nA,ea,1" } }) },
  { route: "POST /price-items/import", ok: 200, employee: 403, foreign: 200, bad: {}, prepare: () => ({ path: "/price-items/import", body: { csv: "name,unit,price\nA,ea,1" } }) },
  { route: "GET /price-items/:id", ok: 200, employee: 200, foreign: 404, prepare: async () => ({ path: `/price-items/${(await make.priceItem()).id}` }) },
  {
    route: "PUT /price-items/:id", ok: 200, employee: 403, foreign: 404, bad: { revision: 1, priceItem: { ...PRICE_ITEM, unit: "bucket" } },
    prepare: async () => ({ path: `/price-items/${(await make.priceItem()).id}`, body: { revision: 1, priceItem: { ...PRICE_ITEM, name: `Item ${newId()}` } } }),
  },
  {
    route: "PUT /price-items/:id/archived", ok: 200, employee: 403, foreign: 404, bad: { archived: true },
    prepare: async () => ({ path: `/price-items/${(await make.priceItem()).id}/archived`, body: { revision: 1, archived: true } }),
  },
  { route: "GET /quotes", ok: 200, employee: 200, foreign: 200, prepare: () => ({ path: "/quotes" }) },
  {
    // The foreign caller names a customer of this company.
    route: "POST /quotes", ok: 201, employee: 201, foreign: 404, bad: { title: "Job" },
    prepare: async () => ({ path: "/quotes", body: { customerId: (await make.customer()).id, title: "Job" } }),
  },
  { route: "GET /quotes/:id", ok: 200, employee: 200, foreign: 404, prepare: async () => ({ path: `/quotes/${(await make.quote()).id}` }) },
  { route: "GET /quotes/:id/versions/:version", ok: 200, employee: 200, foreign: 404, prepare: async () => ({ path: `/quotes/${(await make.quote()).id}/versions/1` }) },
  { route: "GET /quotes/:id/history", ok: 200, employee: 200, foreign: 404, prepare: async () => ({ path: `/quotes/${(await make.quote()).id}/history` }) },
  {
    route: "PUT /quotes/:id/draft", ok: 200, employee: 200, foreign: 404, bad: { revision: 1, draft: {} },
    prepare: async () => {
      const quote = await make.quote();
      return { path: `/quotes/${quote.id}/draft`, body: { revision: 1, draft: draft(quote.customerId) } };
    },
  },
  { route: "POST /quotes/:id/duplicate", ok: 201, employee: 201, foreign: 404, prepare: async () => ({ path: `/quotes/${(await make.quote()).id}/duplicate` }) },
  {
    route: "POST /quotes/:id/revise", ok: 200, employee: 200, foreign: 404, bad: { version: 0 },
    prepare: async () => {
      const quote = await make.quote();
      await database.withTenant(DEMO_TENANT_ID, async (tx) => {
        // Straight to "sent": what matters here is who may revise it.
        await tx.query("UPDATE quote SET status = 'sent' WHERE id = $1", [quote.id]);
      });
      return { path: `/quotes/${quote.id}/revise`, body: { version: 1 } };
    },
  },
  {
    route: "POST /quotes/:id/assistant-draft", ok: 200, employee: 200, foreign: 404, bad: { requestId: "1", job: "", locale: "en" },
    prepare: async () => ({
      path: `/quotes/${(await make.quote()).id}/assistant-draft`,
      body: { requestId: newId(), job: "Replace the toilet", locale: "en" },
    }),
  },
  { route: "GET /assistant", ok: 200, employee: 200, foreign: 200, prepare: () => ({ path: "/assistant" }) },
  { route: "GET /assistant/usage", ok: 200, employee: 403, foreign: 200, prepare: () => ({ path: "/assistant/usage" }) },
  { route: "GET /quotes/summary", ok: 200, employee: 200, foreign: 200, prepare: () => ({ path: "/quotes/summary" }) },
  {
    route: "GET /quotes/:id/attachments", ok: 200, employee: 200, foreign: 404,
    prepare: async () => ({ path: `/quotes/${(await make.photo()).quoteId}/attachments` }),
  },
  {
    route: "PUT /quotes/:id/attachments/:attachmentId", ok: 200, employee: 200, foreign: 404,
    prepare: async () => ({ path: `/quotes/${(await make.quote()).id}/attachments/${newId()}`, body: JPEG }),
  },
  {
    route: "GET /quotes/:id/attachments/:attachmentId", ok: 200, employee: 200, foreign: 404,
    prepare: async () => ({ path: (await make.photo()).path }),
  },
  {
    route: "DELETE /quotes/:id/attachments/:attachmentId", ok: 204, employee: 204, foreign: 404,
    prepare: async () => ({ path: (await make.photo()).path }),
  },
  // The other company has no logo of its own, so it sees none. Listed before the upload below.
  {
    route: "GET /company/logo", ok: 200, employee: 200, foreign: 404,
    prepare: async () => {
      expect((await call(app, tokens.owner, "PUT", "/company/logo", JPEG)).status).toBe(204);
      return { path: "/company/logo" };
    },
  },
  { route: "PUT /company/logo", ok: 204, employee: 403, foreign: 204, prepare: () => ({ path: "/company/logo", body: JPEG }) },
  { route: "DELETE /company/logo", ok: 204, employee: 403, foreign: 204, prepare: () => ({ path: "/company/logo" }) },
  {
    route: "POST /quotes/:id/send", ok: 200, employee: 403, foreign: 404, bad: { version: 1, revision: 2, email: "yes", remind: false },
    prepare: async () => {
      const { id, revision } = await make.ready();
      return { path: `/quotes/${id}/send`, body: { version: 1, revision, email: false, remind: false } };
    },
  },
  { route: "GET /quotes/:id/sending", ok: 200, employee: 200, foreign: 404, prepare: async () => ({ path: `/quotes/${(await make.sent()).id}/sending` }) },
  { route: "POST /quotes/:id/links", ok: 201, employee: 403, foreign: 404, prepare: async () => ({ path: `/quotes/${(await make.sent()).id}/links` }) },
  { route: "DELETE /quotes/:id/links", ok: 204, employee: 403, foreign: 404, prepare: async () => ({ path: `/quotes/${(await make.sent()).id}/links` }) },
  { route: "GET /quotes/:id/questions", ok: 200, employee: 200, foreign: 404, prepare: async () => ({ path: `/quotes/${(await make.sent()).id}/questions` }) },
  {
    route: "POST /quotes/:id/questions/:questionId/answer", ok: 200, employee: 403, foreign: 404, bad: { answer: " " },
    prepare: async () => {
      const { id, questionId } = await make.question();
      return { path: `/quotes/${id}/questions/${questionId}/answer`, body: { answer: "On Monday" } };
    },
  },
  { route: "GET /quotes/:id/versions/:version/pdf", ok: 200, employee: 200, foreign: 404, prepare: async () => ({ path: `/quotes/${(await make.sent()).id}/versions/1/pdf` }) },
  {
    route: "GET /quotes/:id/versions/:version/logo", ok: 200, employee: 200, foreign: 404,
    prepare: async () => {
      expect((await call(app, tokens.owner, "PUT", "/company/logo", JPEG)).status).toBe(204);
      return { path: `/quotes/${(await make.sent()).id}/versions/1/logo` };
    },
  },
  { route: "GET /mailbox", ok: 200, employee: 403, foreign: 200, prepare: () => ({ path: "/mailbox" }) },
  { route: "GET /session", ok: 200, employee: 200, foreign: 200, prepare: () => ({ path: "/session" }) },
];

/** Tested on their own: the first ones below, and the customer's in public.test.ts. */
const PUBLIC_ROUTES = [
  "GET /health", "POST /session/demo", "POST /session", "GET /session/options",
  "GET /public/quote", "GET /public/quote/logo", "POST /public/quote/pdf", "POST /public/quote/view",
  "POST /public/quote/total", "POST /public/quote/accept", "POST /public/quote/decline", "POST /public/quote/questions",
];
const SIGN_OUT = "DELETE /session";
/** Tested in sign-in.test.ts: the people of the demo have no password. */
const CHANGE_PASSWORD = "PUT /session/password";

describe("every route", () => {
  it("is listed here, so a new one cannot skip these checks", () => {
    const actual = app.routes
      .filter((route) => route.method !== "ALL")
      .map((route) => `${route.method} ${route.path.replace(/^\/api/, "")}`);
    const listed = [...ROUTES.map((each) => each.route), ...PUBLIC_ROUTES, SIGN_OUT, CHANGE_PASSWORD];
    expect([...new Set(actual)].sort()).toEqual(listed.sort());
  });

  const sendTo = async ({ route, prepare }: RouteCase, token: string | null, replacement?: unknown) => {
    const { path, body } = await prepare();
    let content = replacement ?? body;
    if (route === "PUT /company" && replacement === undefined && token !== null) {
      const current = await call(app, token, "GET", "/company");
      const { revision } = z.object({ revision: z.number() }).parse(current.body["company"]);
      content = { revision, company: COMPANY };
    }
    return call(app, token, route.split(" ")[0] ?? "", path, content);
  };

  it.each(ROUTES)("$route answers the owner, the employee and another company as expected", async (each) => {
    expect((await sendTo(each, tokens.owner)).status).toBe(each.ok);
    expect((await sendTo(each, tokens.employee)).status).toBe(each.employee);
    expect((await sendTo(each, tokens.foreign)).status).toBe(each.foreign);
    expect(unexpected).toEqual([]);
  });

  it.each(ROUTES)("$route refuses a request without a session", async (each) => {
    expect(await sendTo(each, null)).toMatchObject({ status: 401, body: { error: { code: "unauthenticated" } } });
  });

  it.each(ROUTES.filter((each) => "bad" in each))("$route refuses invalid input", async (each) => {
    expect(await sendTo(each, tokens.owner, each.bad)).toMatchObject({
      status: 400,
      body: { error: { code: "invalid_input" } },
    });
    expect(await sendTo(each, tokens.owner, "{")).toMatchObject({
      status: 400,
      body: { error: { code: "invalid_json" } },
    });
    expect(unexpected).toEqual([]);
  });
});

describe("sessions", () => {
  it("signs out, and the token stops working", async () => {
    const token = await signIn(app, "employee");
    expect((await call(app, token, "DELETE", "/session")).status).toBe(204);
    expect((await call(app, token, "GET", "/session")).status).toBe(401);
    expect((await call(app, tokens.employee, "GET", "/session")).status).toBe(200);
  });

  it("expires after twelve hours", async () => {
    const token = await signIn(app, "owner");
    try {
      now = new Date(START.getTime() + 12 * 3_600_000 - 1);
      expect((await call(app, token, "GET", "/session")).status).toBe(200);
      now = new Date(START.getTime() + 12 * 3_600_000);
      expect((await call(app, token, "GET", "/session")).status).toBe(401);
    } finally {
      now = START;
    }
  });

  it("refuses made-up tokens and a token moved to another company", async () => {
    const [, secret = ""] = tokens.owner.split(".");
    for (const token of ["x", "x.y", `${DEMO_TENANT_ID}.`, `${DEMO_TENANT_ID}.${"0".repeat(64)}`, `${OTHER_COMPANY}.${secret}`, `${tokens.owner}.x`]) {
      expect((await call(app, token, "GET", "/quotes")).status).toBe(401);
    }
  });

  it("has no one-click entry outside the demo", async () => {
    const real = appFor(null);
    expect((await call(real, null, "POST", "/session/demo", { role: "owner" })).status).toBe(404);
  });

  it("refuses an unknown role", async () => {
    expect((await call(app, null, "POST", "/session/demo", { role: "admin" })).status).toBe(400);
  });
});

describe("what an employee can see", () => {
  it("never includes a cost or a margin", async () => {
    const quoteId = await firstOf("/quotes?status=accepted");
    const itemId = await firstOf("/price-items");
    const paths = [`/quotes/${quoteId}`, `/quotes/${quoteId}/versions/1`, "/price-items", `/price-items/${itemId}`];
    for (const path of paths) {
      expect((await call(app, tokens.owner, "GET", path)).text).toMatch(/unitCostCents/);
      expect((await call(app, tokens.employee, "GET", path)).text).not.toMatch(/cost|margin/i);
    }
    const copy = await call(app, tokens.employee, "POST", `/quotes/${quoteId}/duplicate`);
    expect(copy.text).not.toMatch(/cost|margin/i);
  });

  it("does not erase the cost when an employee saves a draft", async () => {
    const quote = await make.quote();
    const { id } = await make.priceItem();
    const line = { id: newId(), priceItemId: id, description: "x", unit: "each", quantityThousandths: 1000 };
    const saved = await call(app, tokens.employee, "PUT", `/quotes/${quote.id}/draft`, {
      revision: 1,
      draft: draft(quote.customerId, [line]),
    });
    expect(saved.text).not.toMatch(/cost/i);
    expect((await call(app, tokens.owner, "GET", `/quotes/${quote.id}`)).body["quote"]).toMatchObject({
      lines: [{ unitPriceCents: 100, unitCostCents: 40 }],
      margin: { marginCents: 60 },
    });
  });
});

describe("limits and errors", () => {
  it("explains which input to fix, without technical text", async () => {
    const answer = await call(app, tokens.owner, "POST", "/customers", { name: "A\u0000", email: "nope" });
    expect(answer.body).toEqual({
      error: {
        code: "invalid_input",
        message: "Some of the information is missing or not valid.",
        fields: [
          { path: "name", code: "custom" },
          { path: "email", code: "invalid_format" },
        ],
      },
    });
  });

  it("refuses characters the database cannot store, wherever they arrive", async () => {
    const { id, customerId } = await make.quote();
    const taxes = (taxId: string) => [{ id: taxId, name: "Tax", ratePpm: 1 }];
    const saveWith = (taxId: string) => ({ revision: 1, draft: { ...draft(customerId, []), taxes: taxes(taxId) } });
    const tries: [string, string, unknown?][] = [
      ["GET", "/customers?search=%00"],
      ["GET", "/price-items?search=a%00b"],
      ["GET", "/quotes?search=%00"],
      ["PUT", `/quotes/${id}/attachments/${newId()}?name=%00`, JPEG],
      ["PUT", `/quotes/${id}/draft`, saveWith("a\u0000")],
      ["PUT", `/quotes/${id}/draft`, saveWith("a".repeat(101))],
    ];
    for (const [method, path, body] of tries) {
      const answer = await call(app, tokens.owner, method, path, body);
      expect(answer.status, `${method} ${path}`).toBe(400);
      expect(answer.body["error"]).toMatchObject({ code: "invalid_input" });
    }
    expect(unexpected).toEqual([]);
  });

  it("refuses a body over the limit, announced or not", async () => {
    const big = JSON.stringify({ name: "x".repeat(1024 * 1024) });
    expect((await call(app, tokens.owner, "POST", "/customers", big)).status).toBe(413);
    const announced = await app.request("/api/customers", {
      method: "POST",
      headers: { authorization: `Bearer ${tokens.owner}`, "content-length": "99999999" },
      body: "{}",
    });
    expect(announced.status).toBe(413);
  });

  it.each(["limit=0", "limit=101", "limit=x", "offset=-1", "archived=maybe", `search=${"x".repeat(201)}`])(
    "refuses the query %s",
    async (query) => {
      expect((await call(app, tokens.owner, "GET", `/customers?${query}`)).status).toBe(400);
    },
  );

  it.each(["/quotes/not-an-id", `/quotes/${"0".repeat(36)}`, "/quotes?status=lost", "/nothing"])(
    "answers %s with a clear error",
    async (path) => {
      const { status, body } = await call(app, tokens.owner, "GET", path);
      expect(status).toBe(path.includes("?") ? 400 : 404);
      expect(body).toMatchObject({ error: { message: expect.any(String) as string } });
    },
  );

  it("answers a conflict when the copy being saved is old", async () => {
    const { id } = await make.customer();
    const save = () => call(app, tokens.owner, "PUT", `/customers/${id}`, { revision: 1, customer: CUSTOMER });
    expect((await save()).status).toBe(200);
    expect(await save()).toMatchObject({ status: 409, body: { error: { code: "changed_by_someone_else" } } });
  });

  it("answers amounts too large to be exact", async () => {
    const quote = await make.quote();
    const max = Number.MAX_SAFE_INTEGER;
    const line = { id: newId(), description: "x", unit: "each", quantityThousandths: max, unitPriceCents: max };
    const answer = await call(app, tokens.owner, "PUT", `/quotes/${quote.id}/draft`, {
      revision: 1,
      draft: draft(quote.customerId, [line]),
    });
    expect(answer).toMatchObject({ status: 422, body: { error: { code: "amount_too_large" } } });
  });

  it("explains a price list it cannot read and one with errors", async () => {
    const send = (path: string, csv: string) => call(app, tokens.owner, "POST", `/price-items/${path}`, { csv });
    expect(await send("import/preview", "name\nA")).toMatchObject({
      status: 422,
      body: { error: { code: "missing_columns", fields: [{ path: "unit" }, { path: "price" }] } },
    });
    const wrong = "name,unit,price\n=cmd(),ea,1";
    expect(await send("import/preview", wrong)).toMatchObject({
      status: 200,
      body: { counts: { error: 1 }, rows: [{ line: 2, errors: [{ code: "formula", column: "name" }] }] },
    });
    expect(await send("import", wrong)).toMatchObject({ status: 422, body: { error: { code: "import_has_errors" } } });
  });

  it("hides the details of an unexpected failure and never lets answers be cached", async () => {
    const errors: unknown[] = [];
    const broken = appFor(DEMO_TENANT_ID, {
      newId: () => "not-a-uuid",
      onUnexpectedError: (error) => errors.push(error),
    });
    const response = await broken.request("/api/customers", {
      method: "POST",
      headers: { authorization: `Bearer ${tokens.owner}` },
      body: JSON.stringify(CUSTOMER),
    });
    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      error: { code: "internal", message: "Something went wrong. Please try again." },
    });
    expect(errors).toHaveLength(1);
  });
});

it("revises a sent quote once, and answers a repeat as out of date", async () => {
  const id = await database.withTenant(DEMO_TENANT_ID, async (tx) => {
    const { items } = await listQuotes(tx, { search: "", status: "viewed", customerId: null }, { limit: 1, offset: 0 });
    return items[0]?.id ?? "";
  });
  const revise = () => call(app, tokens.owner, "POST", `/quotes/${id}/revise`, { version: 1 });
  expect(await revise()).toMatchObject({ status: 200, body: { quote: { version: 2, status: "draft" } } });
  expect(await revise()).toMatchObject({ status: 409, body: { error: { code: "stale_version" } } });
  await expect(
    database.withTenant(DEMO_TENANT_ID, (tx) =>
      changeQuote(tx, id, { type: "send", version: 1 }, { userId: null, now: START }),
    ),
  ).rejects.toMatchObject({ reason: "stale_version" });
});

describe("job photos", () => {
  const list = async (quoteId: string) =>
    z
      .object({ attachments: z.array(z.looseObject({ id: z.string() })) })
      .parse((await call(app, tokens.owner, "GET", `/quotes/${quoteId}/attachments`)).body).attachments;

  it("adds one photo when the same upload arrives twice, and removes it twice", async () => {
    const { quoteId, path } = await make.photo();
    expect((await call(app, tokens.owner, "PUT", path, JPEG)).status).toBe(200);
    expect(await list(quoteId)).toHaveLength(1);
    expect((await call(app, tokens.owner, "DELETE", path)).status).toBe(204);
    expect((await call(app, tokens.owner, "DELETE", path)).status).toBe(204);
    expect(await list(quoteId)).toHaveLength(0);
    expect((await call(app, tokens.owner, "GET", path)).status).toBe(404);
  });

  it("refuses what is not a picture, whatever it calls itself", async () => {
    const quoteId = (await make.quote()).id;
    const svg = "<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>";
    const answer = await call(app, tokens.owner, "PUT", `/quotes/${quoteId}/attachments/${newId()}?name=a.png`, svg);
    expect(answer).toMatchObject({ status: 422, body: { error: { code: "unsupported_file" } } });
  });

  it("does not reach a photo through another quote", async () => {
    const { path } = await make.photo();
    const otherQuote = (await make.quote()).id;
    const stolen = `/quotes/${otherQuote}/attachments/${path.split("/").at(-1) ?? ""}`;
    expect((await call(app, tokens.owner, "GET", stolen)).status).toBe(404);
    expect((await call(app, tokens.owner, "DELETE", stolen)).status).toBe(404);
    expect((await call(app, tokens.owner, "PUT", stolen, JPEG)).status).toBe(409);
  });

  it("stops at twenty and cannot change once the quote is sent", async () => {
    const { quoteId, path } = await make.photo();
    for (let count = 1; count < 20; count += 1) {
      await call(app, tokens.owner, "PUT", `/quotes/${quoteId}/attachments/${newId()}`, JPEG);
    }
    const extra = await call(app, tokens.owner, "PUT", `/quotes/${quoteId}/attachments/${newId()}`, JPEG);
    expect(extra).toMatchObject({ status: 422, body: { error: { code: "too_many_attachments" } } });
    await database.withTenant(DEMO_TENANT_ID, (tx) =>
      tx.query("UPDATE quote SET status = 'sent' WHERE id = $1", [quoteId]),
    );
    expect(await call(app, tokens.owner, "DELETE", path)).toMatchObject({
      status: 409,
      body: { error: { code: "quote_not_editable" } },
    });
  });
});

it("adds up quotes by status for the home screen", async () => {
  const answer = await call(appFor(OTHER_COMPANY), tokens.foreign, "GET", "/quotes/summary");
  const summary = z
    .record(z.string(), z.object({ count: z.number(), totalCents: z.number() }))
    .parse(answer.body["summary"]);
  const listed = z
    .object({ total: z.number(), items: z.array(z.object({ status: z.string(), totalCents: z.number() })) })
    .parse((await call(appFor(OTHER_COMPANY), tokens.foreign, "GET", "/quotes?limit=100")).body);
  for (const [status, figures] of Object.entries(summary)) {
    const matching = listed.items.filter((quote) => quote.status === status);
    expect(figures).toEqual({
      count: matching.length,
      totalCents: matching.reduce((sum, quote) => sum + quote.totalCents, 0),
    });
  }
});
