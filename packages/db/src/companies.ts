import {
  adjustmentSchema,
  companyInputSchema,
  currencySchema,
  localeSchema,
  roleSchema,
  taxSchema,
  tenantIdSchema,
  type CompanyInput,
  type Role,
  type TenantId,
} from "@ai-quotes/domain";
import { z } from "zod";
import type { Database, TenantTransaction } from "./database.ts";
import { DataError } from "./errors.ts";
import { integerColumn, parseRow, parseRows, timestampColumn } from "./rows.ts";

const companySchema = z.object({
  name: z.string(),
  locale: localeSchema,
  currency: currencySchema,
  /** The currency can be chosen until the first quote. */
  hasQuotes: z.boolean(),
  timeZone: z.string(),
  validityDays: integerColumn,
  taxes: z.array(taxSchema),
  deposit: adjustmentSchema.nullable(),
  revision: integerColumn,
  /** Where the bytes of the logo are and what they are, or `null` without one. */
  logo: z.object({ key: z.string(), type: z.string() }).nullable(),
});
export type Company = z.infer<typeof companySchema>;

const COMPANY_COLUMNS = `name, locale, currency, next_quote_number > 1 AS "hasQuotes", time_zone AS "timeZone", validity_days AS "validityDays",
  taxes, deposit, revision, CASE WHEN logo_type IS NOT NULL THEN
    jsonb_build_object('key', coalesce(logo_key, tenant_id || '/logo'), 'type', logo_type) END AS logo`;

function companyValues(input: CompanyInput): unknown[] {
  return [
    input.name,
    input.locale,
    input.timeZone,
    input.validityDays,
    JSON.stringify(input.taxes),
    input.deposit === null ? null : JSON.stringify(input.deposit),
    input.currency,
  ];
}

/** Creates the company of this transaction. Returns false when it already exists. */
export async function createCompany(tx: TenantTransaction, input: CompanyInput): Promise<boolean> {
  const rows = await tx.query(
    `INSERT INTO company (name, locale, time_zone, validity_days, taxes, deposit, currency)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)
     ON CONFLICT DO NOTHING RETURNING tenant_id`,
    companyValues(companyInputSchema.parse(input)),
  );
  return rows.length === 1;
}

export async function getCompany(tx: TenantTransaction): Promise<Company> {
  return parseRow(companySchema, await tx.query(`SELECT ${COMPANY_COLUMNS} FROM company`));
}

/** @throws {DataError} `currency_in_use` or `changed_by_someone_else`. */
export async function updateCompany(
  tx: TenantTransaction,
  revision: number,
  input: CompanyInput,
): Promise<Company> {
  const rows = await tx.query(
    `UPDATE company SET name = $1, locale = $2, time_zone = $3, validity_days = $4,
       taxes = $5::jsonb, deposit = $6::jsonb, currency = $7, revision = revision + 1
     WHERE revision = $8 AND (currency = $7 OR next_quote_number = 1) RETURNING ${COMPANY_COLUMNS}`,
    [...companyValues(companyInputSchema.parse(input)), revision],
  );
  if (rows.length === 0) {
    const company = await getCompany(tx);
    throw new DataError(company.revision === revision ? "currency_in_use" : "changed_by_someone_else");
  }
  return parseRow(companySchema, rows);
}

/**
 * Kept apart from the settings, so changing the logo never conflicts with
 * editing them. Quotes that were sent keep the key of the logo they had, so
 * the file of an earlier logo must stay in storage.
 */
export async function setLogo(tx: TenantTransaction, logo: Company["logo"]): Promise<void> {
  await tx.query("UPDATE company SET logo_key = $1, logo_type = $2", [logo?.key ?? null, logo?.type ?? null]);
}

/** Every company, for scheduled work. Needs the owner of the tables: a request can never do this. */
export async function listTenantIds(database: Database): Promise<TenantId[]> {
  const rows = await database.transaction((tx) => tx.query("SELECT tenant_id AS id FROM company ORDER BY tenant_id"));
  return parseRows(z.object({ id: tenantIdSchema }), rows).map((row) => row.id);
}

const userSchema = z.object({ id: z.uuid(), name: z.string(), role: roleSchema });
export type User = z.infer<typeof userSchema>;

export async function createUser(tx: TenantTransaction, user: User): Promise<void> {
  await tx.query(`INSERT INTO "user" (id, name, role) VALUES ($1, $2, $3)`, [
    user.id,
    user.name,
    user.role,
  ]);
}

const signInSchema = z.object({ id: z.uuid(), passwordHash: z.string() });
export type SignInRecord = z.infer<typeof signInSchema>;

const emailKey = (email: string) => email.trim().toLowerCase();

/** The active user who signs in with this address, or `null`. */
export async function findSignIn(tx: TenantTransaction, email: string): Promise<SignInRecord | null> {
  const rows = await tx.query(`SELECT id, password_hash AS "passwordHash" FROM "user" WHERE active AND email = $1`, [
    emailKey(email),
  ]);
  return parseRows(signInSchema, rows)[0] ?? null;
}

/** How one user signs in, or `null` when they have no password, as in the demo. */
export async function getSignIn(
  tx: TenantTransaction,
  userId: string,
): Promise<{ readonly email: string; readonly passwordHash: string } | null> {
  const rows = await tx.query(
    `SELECT email, password_hash AS "passwordHash" FROM "user" WHERE id = $1 AND email IS NOT NULL`,
    [userId],
  );
  return parseRows(z.object({ email: z.string(), passwordHash: z.string() }), rows)[0] ?? null;
}

/** Sets or replaces how a user signs in, and signs them out everywhere. */
export async function setSignIn(
  tx: TenantTransaction,
  userId: string,
  signIn: { readonly email: string; readonly passwordHash: string },
): Promise<void> {
  const rows = await tx.query(`UPDATE "user" SET email = $1, password_hash = $2 WHERE id = $3 RETURNING id`, [
    emailKey(signIn.email),
    signIn.passwordHash,
    userId,
  ]);
  if (rows.length === 0) throw new DataError("not_found");
  await tx.query("DELETE FROM session WHERE user_id = $1", [userId]);
}

/** One user by id, active or not. */
export async function getUser(tx: TenantTransaction, userId: string): Promise<User> {
  return parseRow(userSchema, await tx.query(`SELECT id, name, role FROM "user" WHERE id = $1`, [userId]));
}

/** Active users with a role, oldest id first. */
export async function listUsers(tx: TenantTransaction, role: Role): Promise<User[]> {
  return parseRows(
    userSchema,
    await tx.query(`SELECT id, name, role FROM "user" WHERE active AND role = $1 ORDER BY id`, [role]),
  );
}

/**
 * Lets someone who was turned off come back, as the same person in the history
 * of the quotes. Returns false when nobody turned off has that address.
 */
export async function reactivateUser(
  tx: TenantTransaction,
  user: Omit<User, "id"> & { readonly email: string; readonly passwordHash: string },
): Promise<boolean> {
  const rows = await tx.query(
    `UPDATE "user" SET active = true, name = $1, role = $2, password_hash = $3
     WHERE NOT active AND email = $4 RETURNING id`,
    [user.name, user.role, user.passwordHash, emailKey(user.email)],
  );
  return rows.length === 1;
}

/** Signs a user out everywhere and keeps them out. */
export async function deactivateUser(tx: TenantTransaction, userId: string): Promise<void> {
  await tx.query(`UPDATE "user" SET active = false WHERE id = $1`, [userId]);
  await tx.query("DELETE FROM session WHERE user_id = $1", [userId]);
}

export interface NewSession {
  readonly tokenHash: string;
  readonly userId: string;
  readonly expiresAt: Date;
}

export async function createSession(
  tx: TenantTransaction,
  session: NewSession,
  now: Date,
): Promise<void> {
  await tx.query("DELETE FROM session WHERE expires_at <= $1", [now.toISOString()]);
  await tx.query("INSERT INTO session (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", [
    session.tokenHash,
    session.userId,
    session.expiresAt.toISOString(),
  ]);
}

const sessionUserSchema = userSchema.extend({ expiresAt: timestampColumn });

/** The active user behind a session, or `null` when it is unknown or has expired. */
export async function findSessionUser(
  tx: TenantTransaction,
  tokenHash: string,
  now: Date,
): Promise<User | null> {
  const [row] = parseRows(
    sessionUserSchema,
    await tx.query(
      `SELECT u.id, u.name, u.role, s.expires_at AS "expiresAt"
       FROM session s JOIN "user" u ON u.tenant_id = s.tenant_id AND u.id = s.user_id
       WHERE s.token_hash = $1 AND u.active`,
      [tokenHash],
    ),
  );
  if (row === undefined || row.expiresAt <= now) return null;
  return { id: row.id, name: row.name, role: row.role };
}

export async function deleteSession(tx: TenantTransaction, tokenHash: string): Promise<void> {
  await tx.query("DELETE FROM session WHERE token_hash = $1", [tokenHash]);
}
