import { signatureSchema } from "@ai-quotes/domain";
import { z } from "zod";
import type { TenantTransaction } from "./database.ts";
import { integerColumn, parseRows, timestampColumn } from "./rows.ts";

const acceptanceSchema = z.object({
  quoteId: z.uuid(),
  version: integerColumn,
  /** What the customer typed, or `null` when they only drew their name. */
  signerName: z.string().nullable(),
  signature: signatureSchema.nullable(),
  /** The optional lines the customer added. */
  chosenLineIds: z.array(z.uuid()),
  /** Null only in records older than these two columns. */
  totalCents: integerColumn.nullable(),
  fingerprint: z.string().nullable(),
  acceptedAt: timestampColumn,
});
export type Acceptance = z.infer<typeof acceptanceSchema>;

export async function findAcceptance(
  tx: TenantTransaction,
  quoteId: string,
  version: number,
): Promise<Acceptance | null> {
  const rows = await tx.query(
    `SELECT quote_id AS "quoteId", version, signer_name AS "signerName", signature,
       chosen_line_ids AS "chosenLineIds", total_cents AS "totalCents", fingerprint, accepted_at AS "acceptedAt"
     FROM acceptance WHERE quote_id = $1 AND version = $2`,
    [quoteId, version],
  );
  return parseRows(acceptanceSchema, rows)[0] ?? null;
}

/** The database takes one per quote, for a version that was sent, and never changes it. */
export async function insertAcceptance(tx: TenantTransaction, acceptance: Acceptance): Promise<void> {
  await tx.query(
    `INSERT INTO acceptance (quote_id, version, signer_name, signature, chosen_line_ids, total_cents,
       fingerprint, accepted_at)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8)`,
    [
      acceptance.quoteId,
      acceptance.version,
      acceptance.signerName,
      acceptance.signature === null ? null : JSON.stringify(acceptance.signature),
      JSON.stringify(acceptance.chosenLineIds),
      acceptance.totalCents,
      acceptance.fingerprint,
      acceptance.acceptedAt.toISOString(),
    ],
  );
}
