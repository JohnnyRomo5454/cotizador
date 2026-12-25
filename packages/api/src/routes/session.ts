import {
  createSession,
  deleteSession,
  findSignIn,
  getCompany,
  getSignIn,
  getUser,
  listUsers,
  setSignIn,
  type TenantTransaction,
  type User,
} from "@ai-quotes/db";
import { lineTextSchema, roleSchema, type TenantId } from "@ai-quotes/domain";
import { Hono } from "hono";
import { z } from "zod";
import { AttemptLimit } from "../attempt-limit.ts";
import {
  clientAddress,
  inCompany,
  PUBLIC_BODY_LIMIT,
  readBody,
  signedIn,
  type AppContext,
  type AppDependencies,
  type AppEnv,
} from "../context.ts";
import { ApiError } from "../errors.ts";
import { hashPassword, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, NOBODY, verifyPassword } from "../password.ts";
import { createToken, hashToken } from "../tokens.ts";

const SESSION_HOURS = 12;
/** Attempts on one address of email, from anywhere, in fifteen minutes. */
const MAX_PER_EMAIL = 100;
const tooManyAttempts = () =>
  new ApiError(429, "too_many_attempts", "Too many attempts. Please wait a few minutes and try again.");

const demoBody = z.strictObject({ role: roleSchema });
const passwordBody = z.strictObject({
  email: lineTextSchema(254).toLowerCase(),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});

const changeBody = z.strictObject({
  current: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  next: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
});

/** Who is in, and what every screen needs to know of their company. */
async function who(tx: TenantTransaction, user: User) {
  const { name, currency } = await getCompany(tx);
  return { user, company: { name, currency } };
}

export function sessionRoutes(deps: AppDependencies) {
  const routes = new Hono<AppEnv>();
  const byAddress = new AttemptLimit(deps.now);
  const byEmail = new AttemptLimit(deps.now, MAX_PER_EMAIL);

  /** Opens a session for a user of a company and answers with its token. */
  async function open(c: AppContext, tenantId: TenantId, find: () => Promise<string | undefined>) {
    const token = createToken(tenantId, deps.randomBytes);
    const tokenHash = await hashToken(token);
    const now = deps.now();
    const expiresAt = new Date(now.getTime() + SESSION_HOURS * 3_600_000);
    const userId = await find();
    if (userId === undefined) throw new ApiError(404, "not_found", "We could not find that.");
    const signedIn = await deps.database.withTenant(tenantId, async (tx) => {
      await createSession(tx, { tokenHash, userId, expiresAt }, now);
      return who(tx, await getUser(tx, userId));
    });
    return c.json({ token, expiresAt, ...signedIn }, 201);
  }

  /** How this install lets people in, for the first screen. */
  routes.get("/options", (c) =>
    c.json({ demo: deps.demoTenantId !== null, password: deps.passwordSignIn !== undefined }),
  );

  routes.post("/demo", async (c) => {
    const { role } = await readBody(c, demoBody);
    const tenantId = deps.demoTenantId;
    if (tenantId === null) throw new ApiError(404, "not_found", "We could not find that.");
    return open(c, tenantId, () => deps.database.withTenant(tenantId, async (tx) => (await listUsers(tx, role))[0]?.id));
  });

  routes.post("/", async (c) => {
    if (deps.passwordSignIn === undefined) throw new ApiError(404, "not_found", "We could not find that.");
    const { email, password } = await readBody(c, passwordBody, PUBLIC_BODY_LIMIT);
    const address = clientAddress(c);
    if (byAddress.isBlocked(address) || byEmail.isBlocked(email)) throw tooManyAttempts();
    // Counted before the slow check, so many requests at once cannot all get through.
    byAddress.recordFailure(address);
    byEmail.recordFailure(email);

    let checked = false;
    for (const tenantId of await deps.passwordSignIn.companies()) {
      const found = await deps.database.withTenant(tenantId, (tx) => findSignIn(tx, email));
      if (found === null) continue;
      checked = true;
      if (!(await verifyPassword(password, found.passwordHash))) continue;
      byAddress.forgive(address);
      byEmail.forgive(email);
      return open(c, tenantId, () => Promise.resolve(found.id));
    }
    if (!checked) await verifyPassword(password, NOBODY);
    // The same words for a wrong address and a wrong password.
    throw new ApiError(401, "wrong_sign_in", "That email or password is not right.");
  });

  /** Closes every session of that person, whoever has them, and opens a new one here. */
  routes.put("/password", signedIn(deps), async (c) => {
    const { current, next } = await readBody(c, changeBody, PUBLIC_BODY_LIMIT);
    const { tenantId, user } = c.get("session");
    const signIn = await inCompany(deps, c, (tx) => getSignIn(tx, user.id));
    if (signIn === null) throw new ApiError(404, "not_found", "We could not find that.");
    // Guessing it from an open session counts like guessing it at the door.
    if (byEmail.isBlocked(signIn.email)) throw tooManyAttempts();
    byEmail.recordFailure(signIn.email);
    if (!(await verifyPassword(current, signIn.passwordHash))) {
      throw new ApiError(403, "wrong_password", "The current password is not right.");
    }
    byEmail.forgive(signIn.email);
    const passwordHash = await hashPassword(next, deps.randomBytes);
    await inCompany(deps, c, (tx) => setSignIn(tx, user.id, { email: signIn.email, passwordHash }));
    return open(c, tenantId, () => Promise.resolve(user.id));
  });

  routes.get("/", signedIn(deps), async (c) => {
    return c.json(await inCompany(deps, c, (tx) => who(tx, c.get("session").user)));
  });

  routes.delete("/", signedIn(deps), async (c) => {
    await inCompany(deps, c, (tx) => deleteSession(tx, c.get("session").tokenHash));
    return c.body(null, 204);
  });

  return routes;
}
