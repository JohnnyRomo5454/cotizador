import { z } from "zod";
import type { TenantTransaction } from "./database.ts";
import { DataError } from "./errors.ts";
import { recordEvent, type Actor } from "./quotes.ts";
import { integerColumn, parseRow, parseRows, timestampColumn } from "./rows.ts";

/** Enough for a conversation, and a limit for whoever holds a link. */
const MAX_QUESTIONS = 20;

const questionSchema = z.object({
  id: z.uuid(),
  version: integerColumn,
  text: z.string(),
  askedAt: timestampColumn,
  answer: z.string().nullable(),
  answeredAt: timestampColumn.nullable(),
});
export type Question = z.infer<typeof questionSchema>;

const COLUMNS = `id, version, text, asked_at AS "askedAt", answer, answered_at AS "answeredAt"`;

export async function listQuestions(tx: TenantTransaction, quoteId: string): Promise<Question[]> {
  const rows = await tx.query(`SELECT ${COLUMNS} FROM question WHERE quote_id = $1 ORDER BY asked_at, id`, [quoteId]);
  return parseRows(questionSchema, rows);
}

/** Keeps a question of the customer. The page chooses the id, so sending it twice keeps one. */
export async function askQuestion(
  tx: TenantTransaction,
  question: { readonly id: string; readonly quoteId: string; readonly version: number; readonly text: string },
  now: Date,
): Promise<void> {
  // Questions of the same quote take turns, so the limit cannot be passed by sending many at once.
  await tx.query("SELECT id FROM quote WHERE id = $1 FOR UPDATE", [question.quoteId]);
  const asked = await listQuestions(tx, question.quoteId);
  if (asked.some((each) => each.id === question.id)) return;
  if (asked.length >= MAX_QUESTIONS) throw new DataError("too_many_questions");
  await tx.query("INSERT INTO question (id, quote_id, version, text, asked_at) VALUES ($1, $2, $3, $4, $5)", [
    question.id,
    question.quoteId,
    question.version,
    question.text,
    now.toISOString(),
  ]);
  await recordEvent(tx, question.quoteId, question.version, "asked", { userId: null, now });
}

/** Answers once: the customer may have read it already. Returns whether it is new. */
export async function answerQuestion(
  tx: TenantTransaction,
  quoteId: string,
  id: string,
  answer: string,
  actor: Actor,
): Promise<{ readonly question: Question; readonly isNew: boolean }> {
  const rows = await tx.query(`SELECT ${COLUMNS} FROM question WHERE quote_id = $1 AND id = $2 FOR UPDATE`, [quoteId, id]);
  const question = parseRow(questionSchema, rows);
  if (question.answer === answer) return { question, isNew: false };
  if (question.answer !== null) throw new DataError("already_answered");
  const answered = await tx.query(
    `UPDATE question SET answer = $1, answered_at = $2, answered_by = $3 WHERE id = $4 RETURNING ${COLUMNS}`,
    [answer, actor.now.toISOString(), actor.userId, id],
  );
  await recordEvent(tx, quoteId, question.version, "answered", actor);
  return { question: parseRow(questionSchema, answered), isNew: true };
}
