import {
  adjustmentSchema,
  companyInputSchema,
  localeSchema,
  roleSchema,
  taxSchema,
  type CompanyInput,
  type Role,
} from "@ai-quotes/domain";
import { z } from "zod";
import type { TenantTransaction } from "./database.ts";
import { DataError } from "./errors.ts";
import { integerColumn, parseRow, parseRows, timestampColumn } from "./rows.ts";

const companySchema = z.object({
  name: z.string(),
  locale: localeSchema,
  timeZone: z.string(),
  validityDays: integerColumn,
  taxes: z.array(taxSchema),
  deposit: adjustmentSchema.nullable(),
  revision: integerColumn,
  /** Content type of the logo, or `null` without one. */
  logoType: z.string().nullable(),
});
export type Company = z.infer<typeof companySchema>;

const COMPANY_COLUMNS = `name, locale, time_zone AS "timeZone", validity_days AS "validityDays",
  taxes, deposit, revision, logo_type AS "logoType"`;

function companyValues(input: CompanyInput): unknown[] {
  return [
    input.name,
    input.locale,
    input.timeZone,
    input.validityDays,
    JSON.stringify(input.taxes),
    input.deposit === null ? null : JSON.stringify(input.deposit),
  ];
}

/** Creates the company of this transaction. Returns false when it already exists. */
export async function createCompany(tx: TenantTransaction, input: CompanyInput): Promise<boolean> {
  const rows = await tx.query(
    `INSERT INTO company (name, locale, time_zone, validity_days, taxes, deposit)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)
     ON CONFLICT DO NOTHING RETURNING tenant_id`,
    companyValues(companyInputSchema.parse(input)),
  );
  return rows.length === 1;
}

export async function getCompany(tx: TenantTransaction): Promise<Company> {
  return parseRow(companySchema, await tx.query(`SELECT ${COMPANY_COLUMNS} FROM company`));
}

export async function updateCompany(
  tx: TenantTransaction,
  revision: number,
  input: CompanyInput,
): Promise<Company> {
  const rows = await tx.query(
    `UPDATE company SET name = $1, locale = $2, time_zone = $3, validity_days = $4,
       taxes = $5::jsonb, deposit = $6::jsonb, revision = revision + 1
     WHERE revision = $7 RETURNING ${COMPANY_COLUMNS}`,
    [...companyValues(companyInputSchema.parse(input)), revision],
  );
  if (rows.length === 0) throw new DataError("changed_by_someone_else");
  return parseRow(companySchema, rows);
}

/** Kept apart from the settings, so changing the logo never conflicts with editing them. */
export async function setLogoType(tx: TenantTransaction, logoType: string | null): Promise<void> {
  await tx.query("UPDATE company SET logo_type = $1", [logoType]);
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

/** Active users with a role, oldest id first. */
export async function listUsers(tx: TenantTransaction, role: Role): Promise<User[]> {
  return parseRows(
    userSchema,
    await tx.query(`SELECT id, name, role FROM "user" WHERE active AND role = $1 ORDER BY id`, [role]),
  );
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
