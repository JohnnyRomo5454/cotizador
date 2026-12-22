import { insertCustomer, listCustomers, type TenantDatabase } from "@ai-quotes/db";
import type { TenantId } from "@ai-quotes/domain";
import { Hono } from "hono";
import { z } from "zod";

export interface AppDependencies {
  readonly database: TenantDatabase;
  /** Decides which company a request acts for. `null` means not signed in. */
  readonly resolveTenant: (request: Request) => TenantId | null;
  readonly newId: () => string;
  /** Receives unexpected failures. The caller of the API never sees them. */
  readonly onUnexpectedError: (error: unknown) => void;
}

const newCustomerSchema = z.strictObject({ name: z.string().trim().min(1).max(200) });

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

/** Builds the HTTP API. The same instance runs in a browser tab or behind a Node server. */
export function createApp(deps: AppDependencies) {
  const app = new Hono<{ Variables: { tenantId: TenantId } }>();

  app.get("/api/health", (c) => c.json({ status: "ok" }));

  app.use("/api/*", async (c, next) => {
    const tenantId = deps.resolveTenant(c.req.raw);
    if (tenantId === null) {
      return c.json(errorBody("unauthenticated", "Please sign in to continue."), 401);
    }
    c.set("tenantId", tenantId);
    await next();
    return undefined;
  });

  app.get("/api/customers", async (c) => {
    const customers = await listCustomers(deps.database, c.get("tenantId"));
    return c.json({ customers });
  });

  app.post("/api/customers", async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const input = newCustomerSchema.safeParse(body);
    if (!input.success) {
      return c.json(errorBody("invalid_input", "Enter a customer name of up to 200 characters."), 400);
    }
    const customer = { id: deps.newId(), name: input.data.name };
    await insertCustomer(deps.database, c.get("tenantId"), customer);
    return c.json({ customer }, 201);
  });

  app.notFound((c) => c.json(errorBody("not_found", "We could not find that."), 404));

  app.onError((error, c) => {
    deps.onUnexpectedError(error);
    return c.json(errorBody("internal", "Something went wrong. Please try again."), 500);
  });

  return app;
}
