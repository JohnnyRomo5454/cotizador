import { z } from "zod";
import type { TenantTransaction } from "./database.ts";
import { integerColumn, parseRows, timestampColumn } from "./rows.ts";

export const MAIL_KINDS = ["quote", "reminder", "answer"] as const;
export type MailKind = (typeof MAIL_KINDS)[number];

/** After this, a delivery that never finished is tried again: the process probably stopped. */
const ABANDONED_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;

const mailSchema = z.object({
  id: z.uuid(),
  quoteId: z.uuid(),
  version: integerColumn,
  kind: z.enum(MAIL_KINDS),
  questionId: z.uuid().nullable(),
  recipient: z.string(),
  attempts: integerColumn,
});
export type WaitingMail = z.infer<typeof mailSchema>;

const COLUMNS = `id, quote_id AS "quoteId", version, kind, question_id AS "questionId", recipient, attempts`;

export interface NewMail {
  readonly id: string;
  readonly quoteId: string;
  readonly version: number;
  readonly kind: MailKind;
  readonly questionId: string | null;
  readonly recipient: string;
  /** Calendar date in the company's time zone. */
  readonly dueOn: string;
}

/**
 * Leaves an email to be sent, in the same transaction as what it is about.
 * There is at most one of each kind per version, however often it is asked for.
 */
export async function queueMail(tx: TenantTransaction, mail: NewMail, now: Date): Promise<void> {
  await tx.query(
    `INSERT INTO mail (id, quote_id, version, kind, question_id, recipient, due_on, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $8) ON CONFLICT DO NOTHING`,
    [mail.id, mail.quoteId, mail.version, mail.kind, mail.questionId, mail.recipient, mail.dueOn, now.toISOString()],
  );
}

/** Takes the next email that is due, so that no one else sends it. `null` when there is none. */
export async function claimMail(
  tx: TenantTransaction,
  today: string,
  now: Date,
  /** Only the emails of this quote. */
  quoteId: string | null = null,
): Promise<WaitingMail | null> {
  const abandoned = new Date(now.getTime() - ABANDONED_MS).toISOString();
  const rows = await tx.query(
    `UPDATE mail SET status = 'sending', attempts = attempts + 1, updated_at = $2
     WHERE id = (
       SELECT id FROM mail
       WHERE due_on <= $1::date AND ($4::uuid IS NULL OR quote_id = $4::uuid) AND (
         (status = 'pending' AND (attempts = 0 OR updated_at < $3))
         OR (status = 'sending' AND updated_at < $3)
       )
       ORDER BY due_on, created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
     ) RETURNING ${COLUMNS}`,
    [today, now.toISOString(), abandoned, quoteId],
  );
  return parseRows(mailSchema, rows)[0] ?? null;
}

export async function markMailSent(
  tx: TenantTransaction,
  id: string,
  /** What was written, only for the demo mailbox. */
  copy: { readonly subject: string; readonly body: string } | null,
  now: Date,
): Promise<void> {
  await tx.query("UPDATE mail SET status = 'sent', subject = $1, body = $2, updated_at = $3 WHERE id = $4", [
    copy?.subject ?? null,
    copy?.body ?? null,
    now.toISOString(),
    id,
  ]);
}

/** Whether it still has to go out: the quote may have been withdrawn after it was taken. Waits for whoever is changing it. */
export async function isStillSending(tx: TenantTransaction, id: string): Promise<boolean> {
  return (await tx.query("SELECT id FROM mail WHERE id = $1 AND status = 'sending' FOR UPDATE", [id])).length > 0;
}

/** It no longer makes sense, such as a reminder of a quote that was already answered. */
export async function cancelMail(tx: TenantTransaction, id: string, now: Date): Promise<void> {
  await tx.query("UPDATE mail SET status = 'cancelled', updated_at = $1 WHERE id = $2", [now.toISOString(), id]);
}

/** Forgets what was still to be sent about a quote, also what an attempt that was cut left halfway. */
export async function cancelQuoteMail(tx: TenantTransaction, quoteId: string, now: Date): Promise<void> {
  await tx.query("UPDATE mail SET status = 'cancelled', updated_at = $1 WHERE quote_id = $2 AND status IN ('pending', 'sending')", [
    now.toISOString(),
    quoteId,
  ]);
}

/** Waits ten minutes and tries again, up to five times. Not if it was cancelled meanwhile. */
export async function markMailFailed(tx: TenantTransaction, id: string, now: Date): Promise<void> {
  await tx.query(
    `UPDATE mail SET status = CASE WHEN attempts >= ${String(MAX_ATTEMPTS)} THEN 'failed' ELSE 'pending' END,
       updated_at = $1 WHERE id = $2 AND status = 'sending'`,
    [now.toISOString(), id],
  );
}

const statusSchema = z.object({
  id: z.uuid(),
  version: integerColumn,
  kind: z.enum(MAIL_KINDS),
  recipient: z.string(),
  dueOn: z.string(),
  status: z.enum(["pending", "sending", "sent", "cancelled", "failed"]),
  updatedAt: timestampColumn,
});
export type MailStatus = z.infer<typeof statusSchema>;

/** The emails of a quote, without what was written in them. */
export async function listQuoteMail(tx: TenantTransaction, quoteId: string): Promise<MailStatus[]> {
  return parseRows(
    statusSchema,
    await tx.query(
      `SELECT id, version, kind, recipient, due_on::text AS "dueOn", status, updated_at AS "updatedAt"
       FROM mail WHERE quote_id = $1 ORDER BY created_at, due_on, id`,
      [quoteId],
    ),
  );
}

const copySchema = z.object({
  id: z.uuid(),
  quoteId: z.uuid(),
  kind: z.enum(MAIL_KINDS),
  recipient: z.string(),
  subject: z.string(),
  body: z.string(),
  sentAt: timestampColumn,
});
export type MailCopy = z.infer<typeof copySchema>;

/** What the demo "sent", newest first. */
export async function listMailCopies(tx: TenantTransaction, limit: number): Promise<MailCopy[]> {
  return parseRows(
    copySchema,
    await tx.query(
      `SELECT id, quote_id AS "quoteId", kind, recipient, subject, body, updated_at AS "sentAt"
       FROM mail WHERE body IS NOT NULL ORDER BY updated_at DESC, id LIMIT $1`,
      [limit],
    ),
  );
}
