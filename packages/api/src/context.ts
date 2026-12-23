import type { FileStorage, Mailer, RenderQuotePdf } from "@ai-quotes/adapters";
import type { DraftModel } from "@ai-quotes/ai";
import { findSessionUser, type Actor, type AiLimits, type TenantDatabase, type TenantTransaction, type User } from "@ai-quotes/db";
import { IMAGE_TYPES, longTextSchema, removeImageMetadata, sniffImageType, type ImageType, type TenantId } from "@ai-quotes/domain";
import type { Context, MiddlewareHandler } from "hono";
import { z } from "zod";
import { ApiError, invalidInput } from "./errors.ts";
import { can, type Permission } from "./permissions.ts";
import { hashToken, tenantOfToken, type RandomBytes } from "./tokens.ts";

export interface AppDependencies {
  readonly database: TenantDatabase;
  readonly files: FileStorage;
  readonly now: () => Date;
  readonly newId: () => string;
  readonly randomBytes: RandomBytes;
  /** The company anyone may enter with one click, or `null` outside a demo. */
  readonly demoTenantId: TenantId | null;
  /**
   * Turns on signing in with an email and a password, for a real install, and
   * says which companies to look in.
   */
  readonly passwordSignIn?: { readonly companies: () => Promise<readonly TenantId[]> };
  /** The model that drafts quotes and what each company may use, or `null` to write them by hand. */
  readonly assistant: { readonly model: DraftModel; readonly limits: AiLimits } | null;
  readonly renderPdf: RenderQuotePdf;
  /** The address a customer opens, given what the link has to carry. */
  readonly publicUrl: (token: string) => string;
  /** How email goes out, or `null` to share links by hand. `isDemo` keeps a copy instead of delivering. */
  readonly mail: { readonly mailer: Mailer; readonly isDemo: boolean } | null;
  /** Told after each event is saved, once. The history of the quote is the record; this is only a notice. */
  readonly onQuoteEvent?: (event: QuoteNotice) => void;
  /** Receives unexpected failures. The caller of the API never sees them. */
  readonly onUnexpectedError: (error: unknown) => void;
}

export interface QuoteNotice {
  readonly type: "quote.accepted";
  readonly tenantId: TenantId;
  readonly quoteId: string;
  readonly version: number;
  readonly totalCents: number;
  readonly occurredAt: Date;
}

export interface Session {
  readonly tenantId: TenantId;
  readonly tokenHash: string;
  readonly user: User;
}

export interface AppEnv {
  /** Who is calling, as seen by whatever runs the app. Unknown inside a browser. */
  Bindings: { readonly clientAddress?: string };
  Variables: { session: Session };
}
export type AppContext = Context<AppEnv>;

const KIBIBYTE = 1024;
export const BODY_LIMIT = 1024 * KIBIBYTE;
export const IMPORT_BODY_LIMIT = 4 * BODY_LIMIT;
export const PHOTO_BODY_LIMIT = 4 * BODY_LIMIT;
export const LOGO_BODY_LIMIT = BODY_LIMIT;
/** Room for a drawn name. Anyone can call the public routes, so they take no more than they need. */
export const PUBLIC_BODY_LIMIT = 128 * KIBIBYTE;

const bindingsSchema = z.object({ clientAddress: z.string().min(1) });

/** Whoever runs the app may not say, and then everyone counts as one. */
export function clientAddress(c: AppContext): string {
  return bindingsSchema.safeParse(c.env).data?.clientAddress ?? "unknown";
}

/** Travels in a header, so it is never part of an address that gets logged. */
export function bearerToken(c: AppContext): string {
  return /^Bearer (\S+)$/.exec(c.req.header("authorization") ?? "")?.[1] ?? "";
}

export function signedIn(deps: AppDependencies): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const refused = new ApiError(401, "unauthenticated", "Please sign in to continue.");
    const token = bearerToken(c);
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
export async function readBytes(request: Request, limit: number): Promise<Uint8Array> {
  const tooLarge = new ApiError(413, "too_large", "That is too large to process.");
  if (Number(request.headers.get("content-length") ?? 0) > limit) throw tooLarge;
  // Some browsers do not expose the body of a request as a stream.
  const stream = request.body as ReadableStream<Uint8Array> | null | undefined;
  if (!stream) {
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength > limit) throw tooLarge;
    return bytes;
  }
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw tooLarge;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Reads a picture, judged by its bytes and not by the type the caller claims.
 * What the camera wrote in it, such as the place, is removed here, so it is
 * never stored even if the picture did not come from the app.
 */
export async function readImage(c: AppContext, limit: number, allowed: readonly ImageType[] = IMAGE_TYPES) {
  const original = await readBytes(c.req.raw, limit);
  const type = sniffImageType(original);
  const bytes = removeImageMetadata(original);
  if (type === null || bytes === null || !allowed.includes(type)) {
    throw new ApiError(422, "unsupported_file", "Choose a JPEG or PNG picture.");
  }
  return { bytes, type };
}

/** Sends stored bytes that a browser will only ever treat as the picture they are. */
export function imageResponse(bytes: Uint8Array, type: string): Response {
  return new Response(bytes.slice(), {
    headers: { "content-type": type, "x-content-type-options": "nosniff" },
  });
}

/** Always a download with a plain name, never a page of ours. */
export function pdfResponse(bytes: Uint8Array, name: string): Response {
  return new Response(bytes.slice(), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${name}"`,
      "x-content-type-options": "nosniff",
    },
  });
}

export async function readBody<T extends z.ZodType>(
  c: AppContext,
  schema: T,
  limit = BODY_LIMIT,
): Promise<z.infer<T>> {
  const text = new TextDecoder().decode(await readBytes(c.req.raw, limit));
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
export const searchQuery = longTextSchema(200).default("");
export const archivedQuery = z.enum(["true", "false"]).default("false").transform((value) => value === "true");
export const archiveBody = z.strictObject({ revision: revisionSchema, archived: z.boolean() });
