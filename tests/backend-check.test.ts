import { createApp } from "@ai-quotes/api";
import { createTenantDatabase, migrate, openPglite, type Database } from "@ai-quotes/db";
import { tenantIdSchema } from "@ai-quotes/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readConfig, startServer } from "../apps/server/src/server.ts";
import { runBackendCheck } from "../apps/web/src/backend-check.ts";

const HEADER = "x-check-company";

let database: Database;
beforeAll(async () => {
  database = await openPglite();
  await migrate(database);
});
afterAll(() => database.close());

function idGenerator(prefix: string): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `${prefix}-0000-4000-8000-${String(next).padStart(12, "0")}`;
  };
}

function setUp(prefix: string) {
  const newId = idGenerator(prefix);
  const app = createApp({
    database: createTenantDatabase(database),
    resolveTenant: (request) => tenantIdSchema.safeParse(request.headers.get(HEADER)).data ?? null,
    newId,
    onUnexpectedError: (error) => {
      throw error;
    },
  });
  return { newId, handler: async (request: Request) => app.fetch(request) };
}

/** The browser half of this check is e2e/browser-backend.spec.ts. */
describe("the backend check used in the browser also passes on Node", () => {
  it("in-process", async () => {
    const { newId, handler } = setUp("00000001");
    const results = await runBackendCheck({
      send: handler,
      origin: "https://ai-quotes.test",
      tenantHeader: HEADER,
      newId,
    });
    expect(results).toHaveLength(4);
    expect(results.filter((result) => !result.passed)).toEqual([]);
  });

  it("over HTTP", async () => {
    const { newId, handler } = setUp("00000002");
    const server = await startServer(handler, { host: "127.0.0.1", port: 0 });
    try {
      const results = await runBackendCheck({
        send: (request) => fetch(request),
        origin: server.origin,
        tenantHeader: HEADER,
        newId,
      });
      expect(results).toHaveLength(4);
      expect(results.filter((result) => !result.passed)).toEqual([]);
    } finally {
      await server.close();
    }
  });
});

describe("readConfig", () => {
  it("works with no settings at all, and treats blank ones as missing", () => {
    const defaults = { HOST: "127.0.0.1", PORT: 8787, DATA_DIR: ".data/pglite" };
    expect(readConfig({})).toEqual(defaults);
    expect(readConfig({ HOST: "", PORT: "", DATA_DIR: "" })).toEqual(defaults);
  });

  it.each(["abc", "-1", "70000", "80.5"])("refuses the port %s", (PORT) => {
    expect(() => readConfig({ PORT })).toThrow();
  });
});
