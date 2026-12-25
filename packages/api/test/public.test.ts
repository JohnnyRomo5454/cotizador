import { memoryFileStorage, type OutgoingMail } from "@ai-quotes/adapters";
import { queueMail,
  createCompany,
  createSession,
  createTenantDatabase,
  createUser,
  DEMO_TENANT_ID,
  getQuote,
  listHistory,
  listUsers,
  migrate,
  openPglite,
  seedDemo,
  type Database,
  type TenantDatabase,
} from "@ai-quotes/db";
import { tenantIdSchema, type CompanyInput } from "@ai-quotes/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp, runDueWork, type AppDependencies, type QuoteNotice } from "../src/index.ts";
import { createToken, hashToken } from "../src/tokens.ts";
import { DELIVERY } from "./support.ts";

const OTHER_COMPANY = tenantIdSchema.parse("de300000-0000-4000-8000-000000000002");
const START = new Date("2026-05-10T15:00:00Z");
const DAY = 86_400_000;
const COMPANY: CompanyInput = {
  name: "Azulejos del Sur", locale: "es", currency: "USD", timeZone: "America/Mexico_City", validityDays: 30, taxes: [], deposit: null,
};
const SIGNATURE = [[[10, 10], [200, 90], [350, 20]]];

let counter = 0;
const newId = () => {
  counter += 1;
  return `00000000-0000-4000-8000-${counter.toString(16).padStart(12, "0")}`;
};

let owner: Database;
let database: TenantDatabase;
let now = START;
let deps: AppDependencies;
let app: ReturnType<typeof createApp>;
let session = "";
let employee = "";
const unexpected: unknown[] = [];
const notices: QuoteNotice[] = [];
const outbox: OutgoingMail[] = [];
let mailFails = false;

async function call(token: string, method: string, path: string, body?: unknown, address?: string) {
  const response = await app.request(
    `/api${path}`,
    {
      method,
      headers: { authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: body instanceof Uint8Array ? body.slice() : JSON.stringify(body) }),
    },
    address === undefined ? undefined : { clientAddress: address },
  );
  const text = await response.text();
  const json = (text.startsWith("{") ? JSON.parse(text) : {}) as Record<string, unknown>;
  return { status: response.status, json, text, code: (json["error"] as { code?: string } | undefined)?.code };
}

const view = z.looseObject({
  state: z.string(),
  fingerprint: z.string(),
  document: z.looseObject({
    lines: z.array(z.looseObject({ id: z.string(), optional: z.boolean(), included: z.boolean() })),
    totals: z.looseObject({ totalCents: z.number() }),
  }),
  questions: z.array(z.looseObject({ text: z.string(), answer: z.string().nullable() })),
});

async function open(token: string) {
  const { status, json } = await call(token, "GET", "/public/quote");
  expect(status).toBe(200);
  return view.parse(json["quote"]);
}

const tokenOf = (text: string) => /#\/q\/(\S+)/.exec(text)?.[1] ?? "";

interface Options {
  readonly email?: boolean;
  readonly remind?: boolean;
  readonly customerEmail?: string | null;
  readonly locale?: "en" | "es";
  readonly validityDays?: number;
}

/** $100 fixed, $50 to choose, 10 % tax. Everything internal says SECRET. */
async function send(options: Options = {}) {
  const { email = false, remind = false, customerEmail = "ana@example.test", locale = "en", validityDays = 30 } = options;
  const customer = await call(session, "POST", "/customers", { name: "Ana Núñez", email: customerEmail, notes: "SECRET note" });
  const customerId = (customer.json["customer"] as { id: string }).id;
  const created = await call(session, "POST", "/quotes", { customerId, title: "Baño nuevo" });
  const { id } = created.json["quote"] as { id: string };
  const priced = { name: `Item ${newId()}`, unit: "each", unitPriceCents: 1, unitCostCents: 4_242 };
  const item = await call(session, "POST", "/price-items", priced);
  const priceItemId = (item.json["priceItem"] as { id: string }).id;
  const line = { unit: "each", quantityThousandths: 1000, priceItemId, reason: "SECRET reason" };
  const optionId = newId();
  const draft = {
    customerId, title: "Baño nuevo", notes: "Includes cleanup", privateNotes: "SECRET plan", validityDays, locale,
    discount: null, deposit: null, taxes: [{ id: "tax", name: "Sales tax", ratePpm: 100_000 }],
    lines: [
      { ...line, id: newId(), description: "Tile", unitPriceCents: 10_000 },
      { ...line, id: optionId, description: "Light", unitPriceCents: 5_000, optional: true },
    ],
  };
  const saved = await call(session, "PUT", `/quotes/${id}/draft`, { revision: 1, draft });
  expect(saved).toMatchObject({ status: 200 });
  const { revision } = saved.json["quote"] as { revision: number };
  const body = { version: 1, revision, email, remind };
  const sent = await call(session, "POST", `/quotes/${id}/send`, body);
  expect(sent.status).toBe(200);
  return { id, optionId, body, draft, token: tokenOf(String(sent.json["url"])) };
}

const accept = (token: string, overrides: object = {}) =>
  call(token, "POST", "/public/quote/accept", { chosenLineIds: [], totalCents: 11_000, signerName: "Ana Núñez", signature: null, ...overrides });
const history = async (id: string) =>
  (await database.withTenant(DEMO_TENANT_ID, (tx) => listHistory(tx, id))).map((entry) => entry.type);

beforeAll(async () => {
  owner = await openPglite();
  await migrate(owner);
  database = createTenantDatabase(owner);
  await seedDemo(database, { now: START, newId });
  await seedDemo(database, { now: START, newId, tenantId: OTHER_COMPANY });
  deps = {
    ...DELIVERY,
    mail: {
      isDemo: true,
      mailer: {
        send: (mail) => {
          if (mailFails) return Promise.reject(new Error("The provider is down."));
          outbox.push(mail);
          return Promise.resolve();
        },
      },
    },
    database,
    files: memoryFileStorage(),
    now: () => now,
    newId,
    randomBytes: (length) => {
      counter += 1;
      return new Uint8Array(new BigUint64Array(length / 8).fill(BigInt(counter)).buffer);
    },
    demoTenantId: DEMO_TENANT_ID,
    assistant: null,
    onQuoteEvent: (notice) => notices.push(notice),
    onUnexpectedError: (error) => unexpected.push(error),
  };
  // What the sample company had waiting is sent first, so the tests only see their own.
  await runDueWork(deps, DEMO_TENANT_ID);
});
afterAll(() => owner.close());
beforeEach(async () => {
  now = START;
  mailFails = false;
  unexpected.length = 0;
  notices.length = 0;
  outbox.length = 0;
  // A new app counts failed attempts from zero.
  app = createApp(deps);
  const signIn = async (role: string) => String((await call("", "POST", "/session/demo", { role })).json["token"]);
  session = await signIn("owner");
  employee = await signIn("employee");
});

describe("a company that quotes in another currency", () => {
  it("says which one in the link, the email and the PDF, and keeps it", async () => {
    const tenantId = tenantIdSchema.parse(newId());
    const userId = newId();
    session = createToken(tenantId, deps.randomBytes);
    const tokenHash = await hashToken(session);
    await database.withTenant(tenantId, async (tx) => {
      await createCompany(tx, { ...COMPANY, currency: "MXN" });
      await createUser(tx, { id: userId, name: "Dueña", role: "owner" });
      await createSession(tx, { tokenHash, userId, expiresAt: new Date(START.getTime() + DAY) }, START);
    });
    expect((await call(session, "GET", "/session")).json["company"]).toEqual({ name: COMPANY.name, currency: "MXN" });

    const { token } = await send({ email: true, locale: "es" });
    expect((await call(token, "GET", "/public/quote")).json["quote"]).toMatchObject({ document: { currency: "MXN" } });
    expect(outbox[0]?.text).toContain("Total: $110.00\nMontos en pesos mexicanos (MXN).\n");
    expect((await call(token, "POST", "/public/quote/pdf", { chosenLineIds: [] })).status).toBe(200);
    expect((await accept(token)).status).toBe(200);

    const change = await call(session, "PUT", "/company", { revision: 1, company: { ...COMPANY, currency: "USD" } });
    expect([change.status, change.code]).toEqual([409, "currency_in_use"]);
    expect(unexpected).toEqual([]);
  });
});

describe("the link", () => {
  it("shows the quote and nothing internal", async () => {
    const { token, id } = await send();
    const { text, json } = await call(token, "GET", "/public/quote");
    expect(text).not.toMatch(/secret|cost|margin|private|4242|profit|email|phone|tenant|revision|storage/i);
    expect(text).not.toContain(id);
    expect(Object.keys(json["quote"] as object).sort()).toEqual(
      ["acceptance", "document", "fingerprint", "hasLogo", "questions", "state", "timeZone"],
    );
    expect(await open(token)).toMatchObject({ state: "open", document: { title: "Baño nuevo", totals: { totalCents: 11_000 } } });
    const total = await call(token, "POST", "/public/quote/total", { chosenLineIds: [] });
    expect(total.text).not.toMatch(/secret|cost|margin|private|4242/i);
    const accepted = await accept(token);
    expect(accepted.text).not.toMatch(/secret|cost|margin|private|4242|tenant|storage/i);
  });

  it("does not open with a guessed, altered or foreign token, or with a session", async () => {
    const { token } = await send();
    const [, secret = ""] = token.split(".");
    const guesses = [
      "", "x", `${DEMO_TENANT_ID}.${"0".repeat(64)}`, `${OTHER_COMPANY}.${secret}`, `${token}0`, token.slice(0, -1),
      `${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}`, token.toUpperCase(), session,
    ];
    for (const guess of guesses) {
      expect(await call(guess, "GET", "/public/quote")).toMatchObject({ status: 404, code: "link_not_available" });
    }
    // Nor does a link open the contractor's side.
    for (const path of ["/quotes", "/company", "/session", "/mailbox"]) {
      expect((await call(token, "GET", path)).status).toBe(401);
    }
  });

  it.each([
    ["GET", ""], ["GET", "/logo"], ["POST", "/pdf", { chosenLineIds: [] }], ["POST", "/view"], ["POST", "/total", { chosenLineIds: [] }],
    ["POST", "/accept", { chosenLineIds: [], totalCents: 11_000, signerName: "Ana", signature: null }],
    ["POST", "/decline", { reason: "No" }],
    ["POST", "/questions", { id: "00000000-0000-4000-8000-0000000fffff", text: "Hi" }],
  ])("%s /public/quote%s is closed once the link is turned off", async (method, path, body?: unknown) => {
    const { token, id } = await send();
    expect((await call(session, "DELETE", `/quotes/${id}/links`)).status).toBe(204);
    expect(await call(token, method, `/public/quote${path}`, body)).toMatchObject({ status: 404 });
    expect(await history(id)).toEqual(["created", "sent", "link_revoked"]);
  });

  it("stops working ninety days after the quote expired, and says it expired until then", async () => {
    const { token } = await send({ validityDays: 1 });
    now = new Date(START.getTime() + 3 * DAY);
    session = "";
    expect((await open(token)).state).toBe("expired");
    expect((await call(token, "POST", "/public/quote/pdf", { chosenLineIds: [] })).status).toBe(200);
    now = new Date(START.getTime() + 92 * DAY);
    expect((await call(token, "GET", "/public/quote")).status).toBe(404);
  });

  it("can be made again after turning it off", async () => {
    const { token, id } = await send();
    await call(session, "DELETE", `/quotes/${id}/links`);
    await call(session, "DELETE", `/quotes/${id}/links`);
    const again = await call(session, "POST", `/quotes/${id}/links`);
    expect((await open(tokenOf(again.text.replaceAll('"', " ")))).state).toBe("open");
    expect((await call(token, "GET", "/public/quote")).status).toBe(404);
    expect((await history(id)).filter((type) => type === "link_revoked")).toHaveLength(1);
  });

  it("blocks an address after twenty failures, for fifteen minutes, and no one else", async () => {
    const { token } = await send();
    const read = (used: string, address: string) => call(used, "GET", "/public/quote", undefined, address);
    for (let count = 0; count < 20; count += 1) {
      expect((await read(`${DEMO_TENANT_ID}.${count.toString(16).padStart(64, "0")}`, "203.0.113.1")).status).toBe(404);
    }
    expect(await read("x", "203.0.113.1")).toMatchObject({ status: 429, code: "too_many_attempts" });
    expect((await read(token, "203.0.113.1")).status).toBe(429);
    expect((await read(token, "203.0.113.2")).status).toBe(200);
    now = new Date(START.getTime() + 15 * 60_000);
    expect((await read(token, "203.0.113.1")).status).toBe(200);
  });

  it("does not count reading the quote as an attempt", async () => {
    const { token } = await send();
    for (let count = 0; count < 30; count += 1) await open(token);
    expect((await accept(token, { totalCents: 1 })).status).toBe(409);
    expect((await open(token)).state).toBe("open");
  });

  it("records that it was opened, once, and not because it was read", async () => {
    const { token, id } = await send();
    await open(token);
    expect(await history(id)).toEqual(["created", "sent"]);
    await Promise.all([call(token, "POST", "/public/quote/view"), call(token, "POST", "/public/quote/view")]);
    expect(await history(id)).toEqual(["created", "sent", "viewed"]);
  });
});

describe("accepting", () => {
  it("counts a double click once, and tells once", async () => {
    const { token, id } = await send();
    const answers = await Promise.all([accept(token), accept(token), accept(token)]);
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200]);
    expect(new Set(answers.map((answer) => answer.text)).size).toBe(1);
    expect(await history(id)).toEqual(["created", "sent", "viewed", "accepted"]);
    expect(notices).toEqual([
      { type: "quote.accepted", tenantId: DEMO_TENANT_ID, quoteId: id, version: 1, totalCents: 11_000, occurredAt: START },
    ]);
  });

  it("lets one of accept and decline win when they arrive together", async () => {
    for (const first of ["accept", "decline"]) {
      const { token, id } = await send();
      const decline = () => call(token, "POST", "/public/quote/decline", { reason: "Too expensive" });
      const requests = first === "accept" ? [accept(token), decline()] : [decline(), accept(token)];
      const statuses = (await Promise.all(requests)).map((answer) => answer.status);
      expect(statuses.sort()).toEqual([200, 409]);
      const events = await history(id);
      expect(events.filter((type) => type === "accepted" || type === "declined")).toHaveLength(1);
      expect((await open(token)).state).toBe(events.at(-1));
    }
  });

  it("adds what the customer ticked, with the total of the server", async () => {
    const { token, optionId, id } = await send();
    const total = await call(token, "POST", "/public/quote/total", { chosenLineIds: [optionId] });
    expect(total.json["document"]).toMatchObject({ totals: { totalCents: 16_500 } });
    const answer = await accept(token, { chosenLineIds: [optionId], totalCents: 16_500, signerName: null, signature: SIGNATURE });
    expect(answer.json["quote"]).toMatchObject({
      state: "accepted",
      document: { totals: { totalCents: 16_500 }, lines: [{ included: true }, { included: true }] },
      acceptance: { signerName: null, signature: SIGNATURE, acceptedAt: START.toISOString() },
    });
    const { quote } = (await call(session, "GET", `/quotes/${id}`)).json as { quote: { totals: { totalCents: number } } };
    expect(quote.totals.totalCents).toBe(16_500);
  });

  it("refuses a total that was tampered with, and leaves the quote open", async () => {
    const { token, optionId } = await send();
    for (const tampered of [{ totalCents: 1 }, { totalCents: 0 }, { chosenLineIds: [optionId] }, { totalCents: 16_500 }]) {
      expect(await accept(token, tampered)).toMatchObject({ status: 409, code: "total_changed" });
    }
    expect((await open(token)).state).toBe("open");
    expect(notices).toEqual([]);
  });

  it("refuses an item that does not exist, is not optional or is repeated", async () => {
    const { token, optionId } = await send();
    const fixed = (await open(token)).document.lines[0]?.id;
    for (const id of [newId(), fixed]) {
      expect(await accept(token, { chosenLineIds: [id], totalCents: 16_500 })).toMatchObject({ status: 422, code: "unknown_option" });
      expect(await call(token, "POST", "/public/quote/total", { chosenLineIds: [id] })).toMatchObject({ status: 422 });
    }
    expect((await accept(token, { chosenLineIds: [optionId, optionId], totalCents: 22_000 })).status).toBe(400);
  });

  it.each([
    ["no name", { signerName: null }], ["a blank name", { signerName: "  " }], ["a dot as a drawing", { signerName: null, signature: [[[1, 1], [2, 2]]] }],
    ["a drawing outside the box", { signature: [[[0, 0], [601, 1]]] }], ["a total with decimals", { totalCents: 1.5 }],
    ["a price of their own", { unitPriceCents: 1 }], ["another version", { version: 2 }],
  ])("refuses %s", async (_, overrides) => {
    const { token } = await send();
    expect(await accept(token, overrides)).toMatchObject({ status: 400, code: "invalid_input" });
  });

  it("refuses an old version, and says there is a newer one", async () => {
    const { token, id } = await send();
    await call(session, "POST", `/quotes/${id}/revise`, { version: 1 });
    expect((await open(token)).state).toBe("superseded");
    expect(await accept(token)).toMatchObject({ status: 409, code: "stale_version" });
    const revision = ((await call(session, "GET", `/quotes/${id}`)).json["quote"] as { revision: number }).revision;
    const sent = await call(session, "POST", `/quotes/${id}/send`, { version: 2, revision, email: false, remind: false });
    expect(await accept(token)).toMatchObject({ status: 409, code: "stale_version" });
    expect((await call(token, "POST", "/public/quote/questions", { id: newId(), text: "Hi" })).status).toBe(409);
    expect((await accept(tokenOf(String(sent.json["url"])))).status).toBe(200);
  });

  it("refuses an expired one, whether or not it was closed yet", async () => {
    const { token, id } = await send({ validityDays: 1 });
    now = new Date(START.getTime() + 2 * DAY);
    expect(await accept(token)).toMatchObject({ status: 409, code: "past_validity" });
    expect((await call(token, "POST", "/public/quote/decline", { reason: "Late" })).status).toBe(409);
    await runDueWork(deps, DEMO_TENANT_ID);
    await runDueWork(deps, DEMO_TENANT_ID);
    expect((await history(id)).filter((type) => type === "expired")).toHaveLength(1);
    expect((await accept(token)).status).toBe(409);
    expect((await open(token)).state).toBe("expired");
  });

  it("does not accept again with another name or choice", async () => {
    const { token, optionId } = await send();
    await accept(token);
    expect(await accept(token, { signerName: "Someone Else" })).toMatchObject({ status: 409, code: "already_accepted" });
    expect(await accept(token, { chosenLineIds: [optionId], totalCents: 16_500 })).toMatchObject({ status: 409 });
  });
});

describe("declining and asking", () => {
  it("needs a reason, and keeps it for the contractor", async () => {
    const { token, id } = await send();
    expect((await call(token, "POST", "/public/quote/decline", { reason: " " })).status).toBe(400);
    const decline = () => call(token, "POST", "/public/quote/decline", { reason: "We chose <b>another</b> company" });
    expect((await Promise.all([decline(), decline()])).map((answer) => answer.status)).toEqual([200, 200]);
    const { json } = await call(employee, "GET", `/quotes/${id}/history`);
    expect((json["history"] as unknown[]).at(-1)).toMatchObject({ type: "declined", note: "We chose <b>another</b> company" });
  });

  it("asks once, and brings the answer back by link and by email", async () => {
    const { token, id } = await send();
    const questionId = newId();
    const ask = () => call(token, "POST", "/public/quote/questions", { id: questionId, text: "When can you start?" });
    await Promise.all([ask(), ask()]);
    const listed = z.object({ items: z.array(z.looseObject({ id: z.string(), openQuestions: z.number() })) });
    const openQuestions = async () =>
      listed.parse((await call(session, "GET", "/quotes?limit=100")).json).items.find((item) => item.id === id)?.openQuestions;
    expect(await openQuestions()).toBe(1);
    const answer = () => call(session, "POST", `/quotes/${id}/questions/${questionId}/answer`, { answer: "On Monday" });
    expect((await answer()).status).toBe(200);
    expect((await answer()).status).toBe(200);
    expect(await openQuestions()).toBe(0);
    expect((await open(token)).questions).toMatchObject([{ text: "When can you start?", answer: "On Monday" }]);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.text).toContain("On Monday");
    expect((await open(tokenOf(outbox[0]?.text ?? ""))).state).toBe("open");
  });

  it("does not email an answer once the links were turned off", async () => {
    const { token, id } = await send();
    const questionId = newId();
    await call(token, "POST", "/public/quote/questions", { id: questionId, text: "When?" });
    await call(session, "DELETE", `/quotes/${id}/links`);
    expect((await call(session, "POST", `/quotes/${id}/questions/${questionId}/answer`, { answer: "Soon" })).status).toBe(200);
    expect(outbox).toEqual([]);
  });
});

describe("sending", () => {
  it("sends once however often it is asked, with one email", async () => {
    const { id, body } = await send({ email: true, remind: true });
    const again = await call(session, "POST", `/quotes/${id}/send`, body);
    expect(again).toMatchObject({ status: 200, json: { url: null, quote: { status: "sent" } } });
    expect(outbox).toMatchObject([{ to: "ana@example.test", subject: expect.stringContaining("Your quote #") as string }]);
    expect(await history(id)).toEqual(["created", "sent", "emailed"]);
    expect((await call(session, "GET", `/quotes/${id}/sending`)).json).toMatchObject({
      openLinks: 2, email: "demo", mail: [{ kind: "quote", status: "sent" }, { kind: "reminder", status: "pending", dueOn: "2026-06-06" }],
    });
  });

  it("does not send what someone changed after it was reviewed", async () => {
    const { draft } = await send();
    const created = await call(session, "POST", "/quotes", { customerId: draft.customerId, title: "Job" });
    const { id } = created.json["quote"] as { id: string };
    await call(session, "PUT", `/quotes/${id}/draft`, { revision: 1, draft: { ...draft, lines: draft.lines.map((line) => ({ ...line, id: newId() })) } });
    const answer = await call(session, "POST", `/quotes/${id}/send`, { version: 1, revision: 1, email: true, remind: false });
    expect(answer).toMatchObject({ status: 409, code: "changed_by_someone_else" });
    expect(outbox).toEqual([]);
  });

  it("explains that there is nowhere to email it, and sends nothing", async () => {
    const { draft } = await send({ customerEmail: null });
    const created = await call(session, "POST", "/quotes", { customerId: draft.customerId, title: "Job" });
    const { id } = created.json["quote"] as { id: string };
    await call(session, "PUT", `/quotes/${id}/draft`, { revision: 1, draft: { ...draft, lines: draft.lines.map((line) => ({ ...line, id: newId() })) } });
    const body = { version: 1, revision: 2, email: true, remind: false };
    expect(await call(session, "POST", `/quotes/${id}/send`, body)).toMatchObject({ status: 422, code: "customer_has_no_email" });
    app = createApp({ ...deps, mail: null });
    expect(await call(session, "POST", `/quotes/${id}/send`, body)).toMatchObject({ status: 422, code: "email_unavailable" });
    expect((await call(session, "GET", "/mailbox")).status).toBe(404);
    expect((await database.withTenant(DEMO_TENANT_ID, (tx) => getQuote(tx, id))).status).toBe("draft");
  });

  it("writes the email in the language of the quote, and keeps a copy only in the demo", async () => {
    await send({ email: true, locale: "es" });
    expect(outbox[0]?.subject).toMatch(/^Tu cotización #\d+ de Maple Harbor/);
    expect(outbox[0]?.text).toContain("Total: $110.00");
    expect(outbox[0]?.text).not.toMatch(/secret/i);
    const { json } = await call(session, "GET", "/mailbox");
    expect(json["mail"]).toContainEqual(
      expect.objectContaining({ kind: "quote", recipient: "ana@example.test", body: outbox[0]?.text }),
    );
  });

  it("tries again later when the provider fails, and the quote is still sent", async () => {
    mailFails = true;
    const { id } = await send({ email: true });
    expect(await history(id)).toEqual(["created", "sent"]);
    expect(unexpected).toHaveLength(1);
    mailFails = false;
    await runDueWork(deps, DEMO_TENANT_ID);
    expect(outbox).toEqual([]);
    now = new Date(START.getTime() + 11 * 60_000);
    await runDueWork(deps, DEMO_TENANT_ID);
    expect(outbox).toHaveLength(1);
  });

  it("does not let one email that cannot be written hold the others", async () => {
    mailFails = true;
    await send({ email: true, customerEmail: "first@example.test" });
    await send({ email: true, customerEmail: "second@example.test" });
    mailFails = false;
    now = new Date(START.getTime() + 11 * 60_000);
    let isFirst = true;
    const publicUrl = (token: string) => {
      if (!isFirst) return deps.publicUrl(token);
      isFirst = false;
      throw new Error("This one cannot be written.");
    };
    await runDueWork({ ...deps, publicUrl }, DEMO_TENANT_ID);
    expect(outbox.map((mail) => mail.to)).toEqual(["second@example.test"]);
    now = new Date(START.getTime() + 22 * 60_000);
    await runDueWork(deps, DEMO_TENANT_ID);
    expect(outbox.map((mail) => mail.to)).toEqual(["second@example.test", "first@example.test"]);
  });

  it("does not bring back an email whose links were turned off while it was going out", async () => {
    const { id } = await send();
    const mailId = newId();
    const inCompany = <T>(work: Parameters<typeof database.withTenant<T>>[1]) => database.withTenant(DEMO_TENANT_ID, work);
    await inCompany((tx) => queueMail(tx, { id: mailId, quoteId: id, version: 1, kind: "quote", questionId: null, recipient: "ana@example.test", dueOn: "2026-05-10" }, now));
    // The provider is slow, and the contractor turns the links off meanwhile.
    const slow = { send: async () => {
      await call(session, "DELETE", `/quotes/${id}/links`);
      throw new Error("No answer.");
    } };
    await runDueWork({ ...deps, mail: { isDemo: true, mailer: slow } }, DEMO_TENANT_ID);
    now = new Date(START.getTime() + 11 * 60_000);
    await runDueWork(deps, DEMO_TENANT_ID);
    expect(outbox).toEqual([]);
  });

  it("answers whoever sends without waiting for the emails of other quotes", async () => {
    mailFails = true;
    await send({ email: true, customerEmail: "older@example.test" });
    mailFails = false;
    now = new Date(START.getTime() + 11 * 60_000);
    await send({ email: true, customerEmail: "newer@example.test" });
    expect(outbox.map((mail) => mail.to)).toEqual(["newer@example.test"]);
    await runDueWork(deps, DEMO_TENANT_ID);
    expect(outbox).toHaveLength(2);
  });

  it("reminds three days before, once, and only if it still makes sense", async () => {
    const customerEmail = "reminded@example.test";
    const [waiting, accepted, revised, off] = [
      await send({ remind: true, customerEmail }), await send({ remind: true, customerEmail }),
      await send({ remind: true, customerEmail }), await send({ remind: true, customerEmail }),
    ];
    await accept(accepted.token);
    await call(session, "POST", `/quotes/${revised.id}/revise`, { version: 1 });
    await call(session, "DELETE", `/quotes/${off.id}/links`);
    const run = async (day: string) => {
      now = new Date(`${day}T15:00:00Z`);
      await Promise.all([runDueWork(deps, DEMO_TENANT_ID), runDueWork(deps, DEMO_TENANT_ID)]);
    };
    await run("2026-06-05");
    const mine = () => outbox.filter((mail) => mail.to === customerEmail);
    expect(mine()).toEqual([]);
    await run("2026-06-06");
    await run("2026-06-07");
    expect(mine()).toHaveLength(1);
    expect(mine()[0]?.subject).toBe("Your quote from Maple Harbor Renovations is valid until Jun 9, 2026");
    expect(await history(waiting.id)).toEqual(["created", "sent", "reminded"]);
    expect((await open(tokenOf(mine()[0]?.text ?? ""))).state).toBe("open");
  });

  it("does not remind about a quote that lasts less than that", async () => {
    const { id } = await send({ remind: true, validityDays: 3 });
    expect((await call(session, "GET", `/quotes/${id}/sending`)).json["mail"]).toEqual([]);
  });
});

describe("files of a sent version", () => {
  const JPEG = Uint8Array.of(0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9);

  it("gives the customer and the contractor the same PDF, byte by byte", async () => {
    const { token, id } = await send();
    await accept(token);
    const pdf = async (used: string, path: string, body?: string) => {
      const headers = { authorization: `Bearer ${used}`, "content-type": "application/json" };
      const response = await app.request(`/api${path}`, body === undefined ? { headers } : { method: "POST", headers, body });
      expect(response.headers.get("content-type")).toBe("application/pdf");
      expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="quote-\d+-v1.pdf"$/);
      return new Uint8Array(await response.arrayBuffer());
    };
    const theirs = await pdf(token, "/public/quote/pdf", JSON.stringify({ chosenLineIds: [] }));
    expect(theirs).toEqual(await pdf(session, `/quotes/${id}/versions/1/pdf`));
    expect(new TextDecoder().decode(theirs.subarray(0, 8))).toBe("%PDF-1.7");
  });

  it("prints what is ticked before accepting, and only what was accepted after", async () => {
    const { token, optionId } = await send();
    const print = async (chosenLineIds: string[]) => {
      const response = await app.request("/api/public/quote/pdf", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ chosenLineIds }),
      });
      return { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) };
    };
    const [none, ticked, unknown] = [await print([]), await print([optionId]), await print([crypto.randomUUID()])];
    expect([none.status, ticked.status, unknown.status]).toEqual([200, 200, 422]);
    expect(ticked.bytes).not.toEqual(none.bytes);
    await accept(token);
    expect((await print([optionId])).bytes).toEqual((await print([])).bytes);
  });

  it("has no PDF of a draft", async () => {
    const { id } = await send();
    await call(session, "POST", `/quotes/${id}/revise`, { version: 1 });
    expect(await call(session, "GET", `/quotes/${id}/versions/2/pdf`)).toMatchObject({ status: 409, code: "quote_not_sent" });
    expect(await call(session, "POST", `/quotes/${id}/links`)).toMatchObject({ status: 409, code: "quote_not_sent" });
  });

  it("keeps the logo that was sent when the company changes or removes it", async () => {
    expect((await call(session, "PUT", "/company/logo", JPEG)).status).toBe(204);
    const { token } = await send();
    const logo = async () => {
      const response = await app.request("/api/public/quote/logo", { headers: { authorization: `Bearer ${token}` } });
      return new Uint8Array(await response.arrayBuffer());
    };
    expect(await logo()).toEqual(JPEG);
    const other = Uint8Array.of(0xff, 0xd8, 0xff, 0xda, 0, 2, 9, 9, 9, 0xff, 0xd9);
    await call(session, "PUT", "/company/logo", other);
    expect(await logo()).toEqual(JPEG);
    await call(session, "DELETE", "/company/logo");
    expect(await logo()).toEqual(JPEG);
    expect((await open((await send()).token))["hasLogo"]).toBe(false);
    expect((await call(session, "GET", "/company")).text).not.toContain("logo-");
  });

  it("does not take a logo that cannot be printed", async () => {
    const webp = new TextEncoder().encode("RIFF\u0004\0\0\0WEBP");
    expect(await call(session, "PUT", "/company/logo", webp)).toMatchObject({ status: 422, code: "unsupported_file" });
  });
});

it("had no unexpected failures", () => {
  expect(unexpected).toEqual([]);
});

describe("edges of the public link", () => {
  const ask = (token: string, id: string, text: string) => call(token, "POST", "/public/quote/questions", { id, text });

  it("another company cannot touch links, answers or files", async () => {
    const { id, token } = await send();
    const question = newId();
    await ask(token, question, "When can you start?");
    const other = createToken(OTHER_COMPANY, deps.randomBytes);
    const tokenHash = await hashToken(other);
    await database.withTenant(OTHER_COMPANY, async (tx) => {
      const [user] = await listUsers(tx, "owner");
      await createSession(tx, { tokenHash, userId: user?.id ?? "", expiresAt: new Date(START.getTime() + DAY) }, START);
    });
    const statuses = await Promise.all([
      call(other, "POST", `/quotes/${id}/links`),
      call(other, "DELETE", `/quotes/${id}/links`),
      call(other, "GET", `/quotes/${id}/sending`),
      call(other, "GET", `/quotes/${id}/questions`),
      call(other, "POST", `/quotes/${id}/questions/${question}/answer`, { answer: "x" }),
      call(other, "GET", `/quotes/${id}/versions/1/pdf`),
      call(other, "POST", `/quotes/${id}/send`, { version: 1, revision: 2, email: true, remind: false }),
    ]);
    expect(statuses.map((each) => each.status)).toEqual([404, 404, 404, 404, 404, 404, 404]);
    expect((await open(token)).questions).toMatchObject([{ answer: null }]);
    expect(outbox).toEqual([]);
  });

  it("stops at twenty questions, with a clear answer", async () => {
    const { token } = await send();
    for (let count = 0; count < 20; count += 1) expect((await ask(token, newId(), `q${String(count)}`)).status).toBe(200);
    expect(await ask(token, newId(), "one more")).toMatchObject({ status: 422, code: "too_many_questions" });
  });

  it("emails each answer of the same version", async () => {
    const { id, token } = await send();
    const [a, b] = [newId(), newId()];
    await ask(token, a, "First?");
    await ask(token, b, "Second?");
    await call(session, "POST", `/quotes/${id}/questions/${a}/answer`, { answer: "Yes." });
    await call(session, "POST", `/quotes/${id}/questions/${b}/answer`, { answer: "No." });
    expect(outbox).toHaveLength(2);
  });

  it("lets one of two different answers win", async () => {
    const { id, token } = await send();
    const a = newId();
    await ask(token, a, "First?");
    const both = await Promise.all(["Yes.", "No."].map((answer) => call(session, "POST", `/quotes/${id}/questions/${a}/answer`, { answer })));
    expect(both.map((each) => each.status).sort()).toEqual([200, 409]);
    expect(outbox).toHaveLength(1);
  });

  it("gives up on an email after five failures", async () => {
    mailFails = true;
    const { id } = await send({ email: true });
    for (let count = 1; count <= 8; count += 1) {
      now = new Date(START.getTime() + count * 11 * 60_000);
      await runDueWork(deps, DEMO_TENANT_ID);
    }
    expect(unexpected).toHaveLength(5);
    expect((await call(session, "GET", `/quotes/${id}/sending`)).json["mail"]).toMatchObject([{ status: "failed" }]);
  });

  it("sends one email when send is pressed twice at once", async () => {
    const { id, token } = await send({ email: false });
    await call(session, "POST", `/quotes/${id}/revise`, { version: 1 });
    const quote = (await call(session, "GET", `/quotes/${id}`)).json["quote"] as { revision: number };
    const body = { version: 2, revision: quote.revision, email: true, remind: true };
    const both = await Promise.all([1, 2].map(() => call(session, "POST", `/quotes/${id}/send`, body)));
    expect(both.map((each) => each.status)).toEqual([200, 200]);
    expect(outbox).toHaveLength(1);
    expect((await call(token, "GET", "/public/quote")).json["quote"]).toMatchObject({ state: "superseded" });
    expect(await accept(token)).toMatchObject({ status: 409, code: "stale_version" });
  });

  it("rejects a name nobody can see", async () => {
    const { token } = await send();
    for (const signerName of ["   ", "\u200b\u200b", "\u3000", "a\nb", "a\u0000"]) {
      expect((await accept(token, { signerName })).status, JSON.stringify(signerName)).toBe(400);
    }
    expect((await open(token)).state).toBe("open");
  });

  it("counts the last valid day in the time zone of the company", async () => {
    const early = await send();
    const late = await send();
    const company = (await call(session, "GET", "/company")).json["company"] as { timeZone: string };
    expect(company.timeZone).toBe("America/Chicago");
    now = new Date("2026-06-10T03:59:00Z");
    expect((await accept(early.token)).status).toBe(200);
    now = new Date("2026-06-10T07:01:00Z");
    expect((await accept(late.token)).status).toBe(409);
  });
});
