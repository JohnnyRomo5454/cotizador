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
  it("works with no settings at all, treats blank ones as missing and keeps the demo off", () => {
    const defaults = {
      HOST: "127.0.0.1", PORT: 8787, DATA_DIR: ".data/pglite", DEMO_MODE: false,
      PUBLIC_URL: "http://127.0.0.1:5173", CLIENT_ADDRESS_HEADER: null,
      liveAssistant: null, aiLimits: { callsPerDay: 50, microsPerMonth: 20_000_000 },
    };
    expect(readConfig({})).toEqual(defaults);
    expect(readConfig({ HOST: "", PORT: "", DATA_DIR: "", DEMO_MODE: "", ANTHROPIC_API_KEY: "", AI_MODEL: "" })).toEqual(defaults);
  });

  it.each([{ PORT: "abc" }, { PORT: "-1" }, { PORT: "70000" }, { PORT: "80.5" }, { DEMO_MODE: "yes" }, { AI_CALLS_PER_DAY: "-1" }, { PUBLIC_URL: "quotes" }, { PUBLIC_URL: "javascript:alert(1)" }])(
    "refuses %o",
    (env) => {
      expect(() => readConfig(env)).toThrow();
    },
  );

  it("turns the live assistant on only with its model and prices, and names what is missing", () => {
    const live = { ANTHROPIC_API_KEY: "test-key", AI_MODEL: "some-model", AI_PRICE_INPUT: "3", AI_PRICE_OUTPUT: "15" };
    expect(readConfig({ ...live, AI_DOLLARS_PER_MONTH: "7.5" })).toMatchObject({
      liveAssistant: { apiKey: "test-key", model: "some-model", price: { input: 3, output: 15 } },
      aiLimits: { microsPerMonth: 7_500_000 },
    });
    const incomplete = () => readConfig({ ...live, AI_MODEL: "", AI_PRICE_OUTPUT: "" });
    expect(incomplete).toThrow("AI_MODEL, AI_PRICE_OUTPUT");
    expect(incomplete).not.toThrow("test-key");
  });
});
