/**
 * Passwords are kept as PBKDF2-HMAC-SHA256 hashes, made with Web Crypto.
 *
 * The number of iterations is the one OWASP gives for this function:
 * https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
 */
import type { RandomBytes } from "./tokens.ts";

const ITERATIONS = 600_000;
/** A stored hash that asks for more is refused rather than left to run for minutes. */
const MAX_ITERATIONS = 10_000_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;
const STORED = /^pbkdf2-sha256\$(\d{1,8})\$([0-9a-f]{32})\$([0-9a-f]{64})$/;

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 200;

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string) =>
  Uint8Array.from({ length: hex.length / 2 }, (_, index) => Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<string> {
  // The same password can be typed as different bytes on different keyboards.
  const bytes = new TextEncoder().encode(password.normalize("NFKC"));
  const key = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, HASH_BITS);
  return toHex(new Uint8Array(bits));
}

export async function hashPassword(password: string, randomBytes: RandomBytes): Promise<string> {
  const salt = new Uint8Array(randomBytes(SALT_BYTES));
  return `pbkdf2-sha256$${String(ITERATIONS)}$${toHex(salt)}$${await derive(password, salt, ITERATIONS)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, iterations, salt, hash] = STORED.exec(stored) ?? [];
  if (iterations === undefined || salt === undefined || hash === undefined) return false;
  const count = Number(iterations);
  if (count < 1 || count > MAX_ITERATIONS) return false;
  const derived = await derive(password, fromHex(salt), count);
  // Takes the same time wherever the first difference is.
  let difference = 0;
  for (let index = 0; index < hash.length; index += 1) difference |= hash.charCodeAt(index) ^ derived.charCodeAt(index);
  return difference === 0;
}

/** Compared against when nobody has that address, so the answer takes as long. */
export const NOBODY = `pbkdf2-sha256$${String(ITERATIONS)}$${"0".repeat(32)}$${"0".repeat(64)}`;
