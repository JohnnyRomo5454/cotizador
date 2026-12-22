import { findSessionUser, type Actor, type TenantDatabase, type TenantTransaction, type User } from "@ai-quotes/db";
import type { TenantId } from "@ai-quotes/domain";
import type { Context, MiddlewareHandler } from "hono";
import { z } from "zod";
import { ApiError, invalidInput } from "./errors.ts";
import { can, type Permission } from "./permissions.ts";
import { hashToken, tenantOfToken, type RandomBytes } from "./tokens.ts";

export interface AppDependencies {
  readonly database: TenantDatabase;
  readonly now: () => Date;
  readonly newId: () => string;
  readonly randomBytes: RandomBytes;
  /** The company anyone may enter with one click, or `null` outside a demo. */
  readonly demoTenantId: TenantId | null;
  /** Receives unexpected failures. The caller of the API never sees them. */
  readonly onUnexpectedError: (error: unknown) => void;
}

export interface Session {
  readonly tenantId: TenantId;
  readonly tokenHash: string;
  readonly user: User;
}

export interface AppEnv {
  Variables: { session: Session };
}
export type AppContext = Context<AppEnv>;

const KIBIBYTE = 1024;
export const BODY_LIMIT = 1024 * KIBIBYTE;
export const IMPORT_BODY_LIMIT = 4 * BODY_LIMIT;

export function signedIn(deps: AppDependencies): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const refused = new ApiError(401, "unauthenticated", "Please sign in to continue.");
    const token = /^Bearer (\S+)$/.exec(c.req.header("authorization") ?? "")?.[1] ?? "";
    const tenantId = tenantOfToken(token);
    if (tenantId === null) throw refused;
    const tokenHash = await hashToken(token);
    const user = await deps.database.withTenant(tenantId, (tx) =>
      findSessionUser(tx, tokenHash, deps.now()),
    );
    if (user === null) throw refused;
    c.set("session", { tenantId, tokenHash, user });
    await next();
  };
}

/** Every route behind the session declares what it needs. */
export function requires(permission: Permission): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!can(c.get("session").user.role, permission)) {
      throw new ApiError(403, "forbidden", "Your account does not have permission to do this.");
    }
    await next();
  };
}

/** Runs work as the company of the signed-in user. */
export function inCompany<T>(
  deps: AppDependencies,
  c: AppContext,
  work: (tx: TenantTransaction) => Promise<T>,
): Promise<T> {
  return deps.database.withTenant(c.get("session").tenantId, work);
}

export function actorOf(deps: AppDependencies, c: AppContext): Actor {
  return { userId: c.get("session").user.id, now: deps.now() };
}

/** Reads the body without ever holding more than the limit when it arrives as a stream. */
async function readText(request: Request, limit: number): Promise<string> {
  const tooLarge = new ApiError(413, "too_large", "That is too large to process.");
  if (Number(request.headers.get("content-length") ?? 0) > limit) throw tooLarge;
  // Some browsers do not expose the body of a request as a stream.
  const stream = request.body as ReadableStream<Uint8Array> | null | undefined;
  if (!stream) {
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength > limit) throw tooLarge;
    return new TextDecoder().decode(bytes);
  }
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw tooLarge;
    }
    text += decoder.decode(value, { stream: true });
  }
}

export async function readBody<T extends z.ZodType>(
  c: AppContext,
  schema: T,
  limit = BODY_LIMIT,
): Promise<z.infer<T>> {
  const text = await readText(c.req.raw, limit);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiError(400, "invalid_json", "We could not read that request.");
  }
  const result = schema.safeParse(json);
  if (!result.success) throw invalidInput(result.error);
  return result.data;
}

export function readQuery<T extends z.ZodType>(c: AppContext, schema: T): z.infer<T> {
  const result = schema.safeParse(c.req.query());
  if (!result.success) throw invalidInput(result.error);
  return result.data;
}

/** Reads a path parameter. An id that is not an id cannot exist. */
export function readParam<T extends z.ZodType>(c: AppContext, name: string, schema: T): z.infer<T> {
  const result = schema.safeParse(c.req.param(name));
  if (!result.success) throw new ApiError(404, "not_found", "We could not find that.");
  return result.data;
}

export const revisionSchema = z.int().min(1);
export const pageQuery = {
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
};
export const searchQuery = z.string().max(200).default("");
export const archivedQuery = z.enum(["true", "false"]).default("false").transform((value) => value === "true");
export const archiveBody = z.strictObject({ revision: revisionSchema, archived: z.boolean() });
