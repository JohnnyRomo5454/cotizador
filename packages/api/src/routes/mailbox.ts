import { listMailCopies } from "@ai-quotes/db";
import { Hono } from "hono";
import { inCompany, requires, type AppDependencies, type AppEnv } from "../context.ts";
import { ApiError } from "../errors.ts";

const MAX_MESSAGES = 100;

/** What the demo would have sent. With real email there are no copies, and no mailbox. */
export function mailboxRoutes(deps: AppDependencies) {
  const routes = new Hono<AppEnv>();
  routes.get("/", requires("quotes:send"), async (c) => {
    if (deps.mail?.isDemo !== true) throw new ApiError(404, "not_found", "We could not find that.");
    return c.json({ mail: await inCompany(deps, c, (tx) => listMailCopies(tx, MAX_MESSAGES)) });
  });
  return routes;
}
