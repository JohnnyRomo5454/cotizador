import { demoMailer, memoryFileStorage } from "@ai-quotes/adapters";
import { renderQuotePdf } from "@ai-quotes/adapters/pdf";
import { createApp } from "@ai-quotes/api";
import {
  createTenantDatabase,
  DEMO_TENANT_ID,
  migrate,
  openPglite,
  seedDemo,
  type Database,
} from "@ai-quotes/db";
import type { TenantId } from "@ai-quotes/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readConfig, startServer } from "../apps/server/src/server.ts";
import { runBackendCheck, type Backend } from "../apps/web/src/backend-check.ts";
import { SECOND_COMPANY } from "../apps/web/src/check/companies.ts";

const NOW = new Date("2026-05-10T15:00:00Z");

let next = 0;
const newId = () => {
  next += 1;
  return `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
};

let database: Database;
beforeAll(async () => {
  database = await openPglite();
  await migrate(database);
  for (const tenantId of [DEMO_TENANT_ID, SECOND_COMPANY]) {
    await seedDemo(createTenantDatabase(database), { now: NOW, newId, tenantId });
  }
});
afterAll(() => database.close());

function backendOf(demoTenantId: TenantId): Backend {
  const app = createApp({
    database: createTenantDatabase(database),
    files: memoryFileStorage(),
    now: () => NOW,
    newId,
    randomBytes: (length) => {
      next += 1;
      return new Uint8Array(length).fill(next % 256);
    },
    demoTenantId,
    assistant: null,
    renderPdf: renderQuotePdf,
    publicUrl: (token) => `https://quotes.test/#/q/${token}`,
    mail: { mailer: demoMailer, isDemo: true },
    onUnexpectedError: (error) => {
      throw error;
    },
  });
  return { origin: "https://ai-quotes.test", send: async (request) => app.fetch(request) };
}

/** The browser half of this check is e2e/browser-backend.spec.ts. */
describe("the backend check used in the browser also passes on Node", () => {
  it("in-process", async () => {
    const results = await runBackendCheck(backendOf(DEMO_TENANT_ID), backendOf(SECOND_COMPANY));
    expect(results).toHaveLength(8);
    expect(results.filter((result) => !result.passed)).toEqual([]);
  });

  it("over HTTP", async () => {
    const address = { host: "127.0.0.1", port: 0 };
    const servers = [
      await startServer(backendOf(DEMO_TENANT_ID).send, address),
      await startServer(backendOf(SECOND_COMPANY).send, address),
    ] as const;
    try {
      const [first, second] = servers.map(({ origin }) => ({
        origin,
        send: (request: Request) => fetch(request),
      })) as [Backend, Backend];
      const results = await runBackendCheck(first, second);
      expect(results).toHaveLength(8);
      expect(results.filter((result) => !result.passed)).toEqual([]);
    } finally {
      await Promise.all(servers.map((server) => server.close()));
    }
  });
});

describe("startServer", () => {
  it("says who is calling, and only trusts a proxy that it was told about", async () => {
    const seen: string[] = [];
    const answer = (_: Request, address: string) => {
      seen.push(address);
      return new Response();
    };
    const headers = { "x-forwarded-for": "198.51.100.7, 203.0.113.9" };
    for (const addressHeader of [null, "x-forwarded-for"]) {
      const server = await startServer(answer, { host: "127.0.0.1", port: 0, addressHeader });
      await fetch(server.origin, { headers });
      await fetch(server.origin);
      await server.close();
    }
    // What the caller wrote comes first in the list; what the proxy saw comes last.
    expect(seen).toEqual(["127.0.0.1", "127.0.0.1", "203.0.113.9", "127.0.0.1"]);
  });

  it("reports a port that is already in use", async () => {
    const server = await startServer(() => new Response(), { host: "127.0.0.1", port: 0 });
    const port = Number(new URL(server.origin).port);
    await expect(startServer(() => new Response(), { host: "127.0.0.1", port })).rejects.toMatchObject({
      code: "EADDRINUSE",
    });
    await server.close();
  });
});

describe("readConfig", () => {
  const install = { DATABASE_URL: "postgres://app:secret@db:5432/quotes", FILES_DIR: "/data/files", PUBLIC_URL: "https://quotes.test/" };

  it("does not start a real install without its settings, and names every one that is missing", () => {
    expect(() => readConfig({})).toThrow("Missing settings: DATABASE_URL, FILES_DIR, PUBLIC_URL.");
    expect(() => readConfig({ ...install, FILES_DIR: "" })).toThrow("Missing settings: FILES_DIR.");
    expect(() => readConfig({ ...install, RESEND_API_KEY: "re_test" })).toThrow("Missing settings: MAIL_FROM.");
    expect(() => readConfig({ ...install, MAIL_FROM: "quotes@example.test" })).toThrow("Missing settings: RESEND_API_KEY.");
  });

  it("reads a real install, treats blank values as missing and keeps the demo off", () => {
    const expected = {
      HOST: "127.0.0.1", PORT: 8787, DEMO_MODE: false, PUBLIC_URL: "https://quotes.test", CLIENT_ADDRESS_HEADER: null,
      REQUESTS_PER_MINUTE: 600, mail: null, liveAssistant: null, aiLimits: { callsPerDay: 50, microsPerMonth: 20_000_000 },
      storage: { kind: "postgres", url: install.DATABASE_URL, filesDir: "/data/files" },
    };
    expect(readConfig(install)).toMatchObject(expected);
    expect(readConfig({ ...install, HOST: "", PORT: "", DEMO_MODE: "", ANTHROPIC_API_KEY: "", AI_MODEL: "" })).toMatchObject(expected);
  });

  it("needs nothing to try the demo, which never shares a database with real companies", () => {
    expect(readConfig({ DEMO_MODE: "true" })).toMatchObject({
      storage: { kind: "local", dataDir: ".data/pglite" },
      PUBLIC_URL: "http://127.0.0.1:8787",
    });
    expect(() => readConfig({ ...install, DEMO_MODE: "true" })).toThrow("DEMO_MODE cannot be used with DATABASE_URL");
  });

  it.each([
    { PORT: "abc" }, { PORT: "-1" }, { PORT: "70000" }, { PORT: "80.5" }, { DEMO_MODE: "yes" }, { AI_CALLS_PER_DAY: "-1" },
    { PUBLIC_URL: "quotes" }, { PUBLIC_URL: "javascript:alert(1)" }, { DATABASE_URL: "mysql://secret@db" }, { MAIL_FROM: "not an address" },
  ])("refuses %o, naming the setting and not its value", (env) => {
    const attempt = () => readConfig({ ...install, ...env });
    expect(attempt).toThrow(`Invalid settings: ${Object.keys(env).join(", ")}.`);
    expect(attempt).not.toThrow("secret");
  });

  it("turns the live assistant on only with its model and prices, and names what is missing", () => {
    const live = { ...install, ANTHROPIC_API_KEY: "test-key", AI_MODEL: "some-model", AI_PRICE_INPUT: "3", AI_PRICE_OUTPUT: "15" };
    expect(readConfig({ ...live, AI_DOLLARS_PER_MONTH: "7.5" })).toMatchObject({
      liveAssistant: { apiKey: "test-key", model: "some-model", price: { input: 3, output: 15 } },
      aiLimits: { microsPerMonth: 7_500_000 },
    });
    const incomplete = () => readConfig({ ...live, AI_MODEL: "", AI_PRICE_OUTPUT: "" });
    expect(incomplete).toThrow("Missing settings: AI_MODEL, AI_PRICE_OUTPUT.");
    expect(incomplete).not.toThrow("test-key");
  });
});
