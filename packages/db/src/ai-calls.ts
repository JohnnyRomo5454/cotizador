import { z } from "zod";
import type { TenantTransaction } from "./database.ts";
import { DataError } from "./errors.ts";
import { integerColumn, parseRow, parseRows, timestampColumn } from "./rows.ts";

const aiCallSchema = z.object({
  id: z.uuid(),
  quoteId: z.uuid(),
  userId: z.uuid(),
  model: z.string(),
  status: z.enum(["started", "succeeded", "failed"]),
  inputTokens: integerColumn,
  outputTokens: integerColumn,
  /** Millionths of a dollar. */
  costMicros: integerColumn,
  /** The answer that was given, exactly as the caller stored it. */
  result: z.unknown(),
  startedAt: timestampColumn,
  finishedAt: timestampColumn.nullable(),
});
export type AiCall = z.infer<typeof aiCallSchema>;

const COLUMNS = `id, quote_id AS "quoteId", user_id AS "userId", model, status,
  input_tokens AS "inputTokens", output_tokens AS "outputTokens", cost_micros AS "costMicros",
  result, started_at AS "startedAt", finished_at AS "finishedAt"`;

/** What one company may use. */
export interface AiLimits {
  /** In any 24 hours. */
  readonly callsPerDay: number;
  /** In any 30 days, in millionths of a dollar. */
  readonly microsPerMonth: number;
}

export interface NewAiCall {
  /** Chosen by the caller, so a request that is repeated is recognized. */
  readonly id: string;
  readonly quoteId: string;
  readonly userId: string;
  readonly model: string;
  /** The most the call can cost. It counts against the limit while the call runs. */
  readonly reserveMicros: number;
  readonly now: Date;
}

const DAY = 24 * 60 * 60 * 1000;

export interface AiUsage {
  readonly callsToday: number;
  readonly callsThisMonth: number;
  readonly microsThisMonth: number;
}

/** What the company used in the last 24 hours and in the last 30 days. */
export async function getAiUsage(tx: TenantTransaction, now: Date): Promise<AiUsage> {
  const dayAgo = new Date(now.getTime() - DAY).toISOString();
  const monthAgo = new Date(now.getTime() - 30 * DAY).toISOString();
  return parseRow(
    z.object({ callsToday: integerColumn, callsThisMonth: integerColumn, microsThisMonth: integerColumn }),
    await tx.query(
      `SELECT count(*) FILTER (WHERE started_at > $1) AS "callsToday", count(*) AS "callsThisMonth",
         coalesce(sum(cost_micros), 0)::bigint AS "microsThisMonth"
       FROM ai_call WHERE started_at > $2`,
      [dayAgo, monthAgo],
    ),
  );
}

/**
 * Records a call before it is made and reserves its cost, so that several
 * calls at once cannot go over the limit together.
 *
 * @returns the earlier call when the id was already used, and `null` when the
 * caller may go ahead.
 */
export async function startAiCall(
  tx: TenantTransaction,
  call: NewAiCall,
  limits: AiLimits,
): Promise<AiCall | null> {
  await tx.query("SELECT pg_advisory_xact_lock(hashtext('ai-calls:' || $1::text))", [tx.tenantId]);
  const [earlier] = parseRows(
    aiCallSchema,
    await tx.query(`SELECT ${COLUMNS} FROM ai_call WHERE id = $1`, [call.id]),
  );
  if (earlier !== undefined) {
    if (earlier.quoteId !== call.quoteId) throw new DataError("ai_call_conflict");
    return earlier;
  }
  const used = await getAiUsage(tx, call.now);
  if (used.callsToday >= limits.callsPerDay || used.microsThisMonth + call.reserveMicros > limits.microsPerMonth) {
    throw new DataError("ai_limit_reached");
  }
  await tx.query(
    `INSERT INTO ai_call (id, quote_id, user_id, model, status, cost_micros, started_at)
     VALUES ($1, $2, $3, $4, 'started', $5, $6)`,
    [call.id, call.quoteId, call.userId, call.model, call.reserveMicros, call.now.toISOString()],
  );
  return null;
}

export interface AiCallOutcome {
  readonly status: "succeeded" | "failed";
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** `null` keeps the reserved cost: the call may have been charged and nobody knows how much. */
  readonly costMicros: number | null;
  readonly result: unknown;
  readonly now: Date;
}

/** Replaces the reservation with what happened. A call that already ended stays as it is. */
export async function finishAiCall(tx: TenantTransaction, id: string, outcome: AiCallOutcome): Promise<void> {
  await tx.query(
    `UPDATE ai_call SET status = $2, input_tokens = $3, output_tokens = $4,
       cost_micros = coalesce($5::bigint, cost_micros), result = $6::jsonb, finished_at = $7
     WHERE id = $1 AND status = 'started'`,
    [
      id,
      outcome.status,
      outcome.inputTokens,
      outcome.outputTokens,
      outcome.costMicros,
      outcome.result === null ? null : JSON.stringify(outcome.result),
      outcome.now.toISOString(),
    ],
  );
}

const aiCallEntrySchema = aiCallSchema.omit({ result: true, userId: true }).extend({
  userName: z.string(),
  quoteNumber: integerColumn,
});
export type AiCallEntry = z.infer<typeof aiCallEntrySchema>;

/** The company's calls, newest first. */
export async function listAiCalls(tx: TenantTransaction, limit: number): Promise<AiCallEntry[]> {
  return parseRows(
    aiCallEntrySchema,
    await tx.query(
      `SELECT c.id, c.quote_id AS "quoteId", c.model, c.status, c.input_tokens AS "inputTokens",
         c.output_tokens AS "outputTokens", c.cost_micros AS "costMicros", c.started_at AS "startedAt",
         c.finished_at AS "finishedAt", u.name AS "userName", q.number AS "quoteNumber"
       FROM ai_call c
       JOIN "user" u ON u.tenant_id = c.tenant_id AND u.id = c.user_id
       JOIN quote q ON q.tenant_id = c.tenant_id AND q.id = c.quote_id
       ORDER BY c.started_at DESC, c.id LIMIT $1`,
      [limit],
    ),
  );
}
