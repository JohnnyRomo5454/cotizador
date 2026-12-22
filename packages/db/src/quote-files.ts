import { z } from "zod";
import type { TenantTransaction } from "./database.ts";
import { DataError } from "./errors.ts";
import { integerColumn, parseRow, parseRows, timestampColumn } from "./rows.ts";

const attachmentSchema = z.object({
  id: z.uuid(),
  quoteId: z.uuid(),
  fileName: z.string(),
  contentType: z.string(),
  byteSize: integerColumn,
  storageKey: z.string(),
  createdAt: timestampColumn,
});
export type Attachment = z.infer<typeof attachmentSchema>;

const ATTACHMENT_COLUMNS = `id, quote_id AS "quoteId", file_name AS "fileName",
  content_type AS "contentType", byte_size AS "byteSize", storage_key AS "storageKey",
  created_at AS "createdAt"`;

/** Records a stored file. The bytes live in file storage, not in the database. */
export async function addAttachment(tx: TenantTransaction, file: Attachment): Promise<void> {
  await tx.query(
    `INSERT INTO attachment (id, quote_id, file_name, content_type, byte_size, storage_key, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      file.id,
      file.quoteId,
      file.fileName,
      file.contentType,
      file.byteSize,
      file.storageKey,
      file.createdAt.toISOString(),
    ],
  );
}

/** `null` when the company has no attachment with that id. */
export async function findAttachment(tx: TenantTransaction, id: string): Promise<Attachment | null> {
  const rows = await tx.query(`SELECT ${ATTACHMENT_COLUMNS} FROM attachment WHERE id = $1`, [id]);
  return parseRows(attachmentSchema, rows)[0] ?? null;
}

export async function listAttachments(tx: TenantTransaction, quoteId: string): Promise<Attachment[]> {
  return parseRows(
    attachmentSchema,
    await tx.query(
      `SELECT ${ATTACHMENT_COLUMNS} FROM attachment WHERE quote_id = $1 ORDER BY created_at, id`,
      [quoteId],
    ),
  );
}

/** Returns the removed record, so the caller can delete the stored file. */
export async function removeAttachment(tx: TenantTransaction, id: string): Promise<Attachment> {
  return parseRow(
    attachmentSchema,
    await tx.query(`DELETE FROM attachment WHERE id = $1 RETURNING ${ATTACHMENT_COLUMNS}`, [id]),
  );
}

const publicLinkSchema = z.object({
  id: z.uuid(),
  quoteId: z.uuid(),
  version: integerColumn,
  expiresAt: timestampColumn,
  revokedAt: timestampColumn.nullable(),
});
export type PublicLink = z.infer<typeof publicLinkSchema>;

export interface NewPublicLink {
  readonly id: string;
  readonly quoteId: string;
  readonly version: number;
  /** Only the hash is stored, so a copy of the database does not open any quote. */
  readonly tokenHash: string;
  readonly expiresAt: Date;
}

export async function createPublicLink(tx: TenantTransaction, link: NewPublicLink): Promise<void> {
  await tx.query(
    `INSERT INTO public_link (id, quote_id, version, token_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [link.id, link.quoteId, link.version, link.tokenHash, link.expiresAt.toISOString()],
  );
}

/** The link behind a token, or `null` when it is unknown, expired or revoked. */
export async function findOpenPublicLink(
  tx: TenantTransaction,
  tokenHash: string,
  now: Date,
): Promise<PublicLink | null> {
  const [link] = parseRows(
    publicLinkSchema,
    await tx.query(
      `SELECT id, quote_id AS "quoteId", version, expires_at AS "expiresAt", revoked_at AS "revokedAt"
       FROM public_link WHERE token_hash = $1`,
      [tokenHash],
    ),
  );
  if (link === undefined) return null;
  return link.revokedAt === null && link.expiresAt > now ? link : null;
}

/** Revoking twice keeps the first date. */
export async function revokePublicLink(tx: TenantTransaction, id: string, now: Date): Promise<void> {
  await tx.query("UPDATE public_link SET revoked_at = coalesce(revoked_at, $1) WHERE id = $2", [
    now.toISOString(),
    id,
  ]);
}

const acceptanceSchema = z.object({
  quoteId: z.uuid(),
  version: integerColumn,
  signerName: z.string(),
  acceptedAt: timestampColumn,
});
export type Acceptance = z.infer<typeof acceptanceSchema>;

export async function getAcceptance(tx: TenantTransaction, quoteId: string): Promise<Acceptance> {
  return parseRow(
    acceptanceSchema,
    await tx.query(
      `SELECT quote_id AS "quoteId", version, signer_name AS "signerName", accepted_at AS "acceptedAt"
       FROM acceptance WHERE quote_id = $1`,
      [quoteId],
    ),
  );
}

/**
 * Records who accepted a quote. The first record stays: a repeat of the same
 * version returns it, and another version is refused.
 */
export async function recordAcceptance(
  tx: TenantTransaction,
  acceptance: Acceptance,
): Promise<Acceptance> {
  await tx.query(
    `INSERT INTO acceptance (quote_id, version, signer_name, accepted_at)
     VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
    [
      acceptance.quoteId,
      acceptance.version,
      acceptance.signerName,
      acceptance.acceptedAt.toISOString(),
    ],
  );
  const stored = await getAcceptance(tx, acceptance.quoteId);
  if (stored.version !== acceptance.version) throw new DataError("changed_by_someone_else");
  return stored;
}
