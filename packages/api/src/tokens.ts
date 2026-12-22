import { tenantIdSchema, type TenantId } from "@ai-quotes/domain";

const SECRET_BYTES = 32;

export type RandomBytes = (length: number) => Uint8Array;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Only the hash is stored, so a copy of the database opens no session. */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return toHex(new Uint8Array(digest));
}

/**
 * The company id in front says where to look the token up. It grants nothing:
 * the random part has to match a session of that same company.
 */
export function createToken(tenantId: TenantId, randomBytes: RandomBytes): string {
  return `${tenantId}.${toHex(randomBytes(SECRET_BYTES))}`;
}

export function tenantOfToken(token: string): TenantId | null {
  const [tenantId, secret, ...rest] = token.split(".");
  if (rest.length > 0 || secret?.length !== SECRET_BYTES * 2) return null;
  return tenantIdSchema.safeParse(tenantId).data ?? null;
}
