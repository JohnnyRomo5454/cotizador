import { createTenantDatabase, migrate, openPglite, type Database } from "@ai-quotes/db";
import { tenantIdSchema } from "@ai-quotes/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/index.ts";

const COMPANY = "11111111-1111-4111-8111-111111111111";

let database: Database;
beforeAll(async () => {
  database = await openPglite();
  await migrate(database);
});
afterAll(() => database.close());

function setUp(newId: () => string) {
  const errors: unknown[] = [];
  const app = createApp({
    database: createTenantDatabase(database),
    resolveTenant: (request) => tenantIdSchema.safeParse(request.headers.get("x-company")).data ?? null,
    newId,
    onUnexpectedError: (error) => errors.push(error),
  });
  return { app, errors };
}

const post = (body: string) => ({
  method: "POST",
  headers: { "x-company": COMPANY, "content-type": "application/json" },
  body,
});

describe("createApp", () => {
  it.each(["", "not json", "null", "[]", '{"name":7}', '{"name":"A","tenantId":"other"}'])(
    "refuses the body %j",
    async (body) => {
      const { app, errors } = setUp(() => COMPANY);
      const response = await app.request("/api/customers", post(body));
      expect(response.status).toBe(400);
      expect(errors).toEqual([]);
    },
  );

  it("answers unknown routes with a clear error", async () => {
    const { app } = setUp(() => COMPANY);
    const response = await app.request("/api/nothing", { headers: { "x-company": COMPANY } });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "not_found" } });
  });

  it("hides technical details of an unexpected failure", async () => {
    const { app, errors } = setUp(() => "not-a-uuid");
    const response = await app.request("/api/customers", post('{"name":"Ana Tester"}'));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "internal", message: "Something went wrong. Please try again." },
    });
    expect(errors).toHaveLength(1);
  });
});
