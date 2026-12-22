import { createSession, deleteSession, getCompany, listUsers } from "@ai-quotes/db";
import { roleSchema } from "@ai-quotes/domain";
import { Hono } from "hono";
import { z } from "zod";
import { inCompany, readBody, signedIn, type AppDependencies, type AppEnv } from "../context.ts";
import { ApiError } from "../errors.ts";
import { createToken, hashToken } from "../tokens.ts";

const SESSION_HOURS = 12;
const demoBody = z.strictObject({ role: roleSchema });

export function sessionRoutes(deps: AppDependencies) {
  const routes = new Hono<AppEnv>();

  routes.post("/demo", async (c) => {
    const { role } = await readBody(c, demoBody);
    const tenantId = deps.demoTenantId;
    if (tenantId === null) throw new ApiError(404, "not_found", "We could not find that.");
    const token = createToken(tenantId, deps.randomBytes);
    const tokenHash = await hashToken(token);
    const now = deps.now();
    const expiresAt = new Date(now.getTime() + SESSION_HOURS * 3_600_000);
    const user = await deps.database.withTenant(tenantId, async (tx) => {
      const [first] = await listUsers(tx, role);
      if (first !== undefined) await createSession(tx, { tokenHash, userId: first.id, expiresAt }, now);
      return first;
    });
    if (user === undefined) throw new ApiError(404, "not_found", "We could not find that.");
    return c.json({ token, expiresAt, user }, 201);
  });

  routes.get("/", signedIn(deps), async (c) => {
    const { name } = await inCompany(deps, c, getCompany);
    return c.json({ user: c.get("session").user, company: { name } });
  });

  routes.delete("/", signedIn(deps), async (c) => {
    await inCompany(deps, c, (tx) => deleteSession(tx, c.get("session").tokenHash));
    return c.body(null, 204);
  });

  return routes;
}
