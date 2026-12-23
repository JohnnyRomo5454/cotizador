import { Hono } from "hono";
import { signedIn, type AppDependencies, type AppEnv } from "./context.ts";
import { ApiError, toApiError } from "./errors.ts";
import { assistantRoutes } from "./routes/assistant.ts";
import { companyRoutes } from "./routes/company.ts";
import { customerRoutes } from "./routes/customers.ts";
import { mailboxRoutes } from "./routes/mailbox.ts";
import { priceItemRoutes } from "./routes/price-items.ts";
import { publicRoutes } from "./routes/public.ts";
import { quoteRoutes } from "./routes/quotes.ts";
import { sessionRoutes } from "./routes/session.ts";

/** Builds the HTTP API. The same instance runs in a browser tab or behind a Node server. */
export function createApp(deps: AppDependencies) {
  const app = new Hono<AppEnv>().basePath("/api");

  app.use(async (c, next) => {
    await next();
    c.header("cache-control", "no-store");
  });

  app.get("/health", (c) => c.json({ status: "ok" }));
  app.route("/session", sessionRoutes(deps));
  app.route("/public/quote", publicRoutes(deps));

  app.use(signedIn(deps));
  app.route("/company", companyRoutes(deps));
  app.route("/customers", customerRoutes(deps));
  app.route("/price-items", priceItemRoutes(deps));
  app.route("/quotes", quoteRoutes(deps));
  app.route("/assistant", assistantRoutes(deps));
  app.route("/mailbox", mailboxRoutes(deps));

  app.notFound((c) => c.json(new ApiError(404, "not_found", "We could not find that.").body, 404));

  app.onError((error, c) => {
    const expected = toApiError(error);
    if (expected !== null) return c.json(expected.body, expected.status);
    deps.onUnexpectedError(error);
    return c.json(new ApiError(500, "internal", "Something went wrong. Please try again.").body, 500);
  });

  return app;
}
