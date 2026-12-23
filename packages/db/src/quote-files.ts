import { z } from "zod";
import type { TenantTransaction } from "./database.ts";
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
  createdAt: timestampColumn.nullable(),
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
  readonly createdAt: Date;
  readonly expiresAt: Date;
}

export async function createPublicLink(tx: TenantTransaction, link: NewPublicLink): Promise<void> {
  await tx.query(
    `INSERT INTO public_link (id, quote_id, version, token_hash, created_at, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [link.id, link.quoteId, link.version, link.tokenHash, link.createdAt.toISOString(), link.expiresAt.toISOString()],
  );
}

const LINK_COLUMNS = `id, quote_id AS "quoteId", version, created_at AS "createdAt",
  expires_at AS "expiresAt", revoked_at AS "revokedAt"`;

/** The link behind a token, or `null` when it is unknown, expired or revoked. */
export async function findOpenPublicLink(
  tx: TenantTransaction,
  tokenHash: string,
  now: Date,
): Promise<PublicLink | null> {
  const [link] = parseRows(
    publicLinkSchema,
    await tx.query(`SELECT ${LINK_COLUMNS} FROM public_link WHERE token_hash = $1`, [tokenHash]),
  );
  if (link === undefined) return null;
  return link.revokedAt === null && link.expiresAt > now ? link : null;
}

/** Every link of a quote, newest first. What opens them is not stored, so it cannot be shown again. */
export async function listPublicLinks(tx: TenantTransaction, quoteId: string): Promise<PublicLink[]> {
  return parseRows(
    publicLinkSchema,
    await tx.query(
      `SELECT ${LINK_COLUMNS} FROM public_link WHERE quote_id = $1 ORDER BY created_at DESC NULLS LAST, id`,
      [quoteId],
    ),
  );
}

/** Turns off every link of a quote. Returns how many were still working; doing it twice changes nothing. */
export async function revokePublicLinks(tx: TenantTransaction, quoteId: string, now: Date): Promise<number> {
  const revoked = await tx.query(
    `UPDATE public_link SET revoked_at = $1 WHERE quote_id = $2 AND revoked_at IS NULL AND expires_at > $1
     RETURNING id`,
    [now.toISOString(), quoteId],
  );
  return revoked.length;
}
