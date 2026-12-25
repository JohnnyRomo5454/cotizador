import {
  cancelMail,
  claimMail,
  expireQuotes,
  getCompany,
  getQuote,
  isStillSending,
  listQuestions,
  markMailFailed,
  markMailSent,
  recordEvent,
  type TenantTransaction,
  type WaitingMail,
} from "@ai-quotes/db";
import { calendarDateIn, isPastValidity, type TenantId } from "@ai-quotes/domain";
import type { OutgoingMail } from "@ai-quotes/adapters";
import type { AppDependencies } from "./context.ts";
import { answerMail, quoteMail, reminderMail } from "./mail-text.ts";
import { createLink, sentVersion } from "./sent-quote.ts";

/** Emails sent in one go. The rest wait for the next round. */
const MAX_PER_ROUND = 50;

/** Quotes closed in one transaction: while it lasts, a customer who opens one of them waits. */
const EXPIRED_AT_ONCE = 100;

/**
 * Does what time brings: closes the quotes that expired and sends the emails
 * that are due. It can run at any moment, more than once and in several places
 * at the same time.
 */
export async function runDueWork(deps: AppDependencies, tenantId: TenantId): Promise<void> {
  const closeExpired = () => deps.database.withTenant(tenantId, (tx) => expireQuotes(tx, deps.now(), EXPIRED_AT_ONCE));
  while ((await closeExpired()) === EXPIRED_AT_ONCE);
  await deliverMail(deps, tenantId);
}

/**
 * Sends the emails that are due. One that fails is tried again in a later round, and does not stop the others.
 * With `quoteId`, only the ones of that quote: who just sent it does not wait for the rest.
 */
export async function deliverMail(deps: AppDependencies, tenantId: TenantId, quoteId: string | null = null): Promise<void> {
  if (deps.mail === null) return;
  const { mailer, isDemo } = deps.mail;
  const inCompany = <T>(work: (tx: TenantTransaction) => Promise<T>) => deps.database.withTenant(tenantId, work);
  const failed = async (id: string, error: unknown) => {
    deps.onUnexpectedError(error);
    await inCompany((tx) => markMailFailed(tx, id, deps.now()));
  };

  for (let count = 0; count < MAX_PER_ROUND; count += 1) {
    const claimed = await inCompany(async (tx) => {
      const { timeZone } = await getCompany(tx);
      const today = calendarDateIn(timeZone, deps.now());
      const waiting = await claimMail(tx, today, deps.now(), quoteId);
      return waiting === null ? null : { waiting, today };
    });
    if (claimed === null) return;
    const { waiting, today } = claimed;
    let mail: OutgoingMail | null;
    try {
      // Apart from taking it: if it cannot be written, the attempt still counts.
      mail = await inCompany(async (tx) => {
        if (!(await isStillSending(tx, waiting.id))) return null;
        const written = await write(deps, tx, tenantId, waiting, today);
        if (written === null) await cancelMail(tx, waiting.id, deps.now());
        return written;
      });
    } catch (error) {
      await failed(waiting.id, error);
      continue;
    }
    if (mail === null) continue;
    try {
      // Outside any transaction: a slow provider must not hold the database.
      await mailer.send(mail);
    } catch (error) {
      await failed(waiting.id, error);
      continue;
    }
    await inCompany(async (tx) => {
      await markMailSent(tx, waiting.id, isDemo ? { subject: mail.subject, body: mail.text } : null, deps.now());
      if (waiting.kind === "answer") return;
      const type = waiting.kind === "quote" ? "emailed" : "reminded";
      await recordEvent(tx, waiting.quoteId, waiting.version, type, { userId: null, now: deps.now() });
    });
  }
}

/** Writes the email with a link of its own, or returns `null` when it no longer makes sense. */
async function write(
  deps: AppDependencies,
  tx: TenantTransaction,
  tenantId: TenantId,
  waiting: WaitingMail,
  today: string,
): Promise<OutgoingMail | null> {
  const quote = await getQuote(tx, waiting.quoteId);
  if (quote.version !== waiting.version || quote.sentAt === null || quote.validUntil === null) return null;
  const isOpen = (quote.status === "sent" || quote.status === "viewed") && !isPastValidity(quote.validUntil, today);
  if (waiting.kind !== "answer" && !isOpen) return null;
  const question =
    waiting.kind === "answer" ? (await listQuestions(tx, quote.id)).find((each) => each.id === waiting.questionId) : undefined;
  if (waiting.kind === "answer" && typeof question?.answer !== "string") return null;

  const { document } = await sentVersion(quote);
  const content = { document, url: await createLink(deps, tx, tenantId, quote) };
  const written =
    waiting.kind === "quote"
      ? quoteMail(content)
      : waiting.kind === "reminder"
        ? reminderMail(content)
        : answerMail(content, question?.text ?? "", question?.answer ?? "");
  return { id: waiting.id, to: waiting.recipient, fromName: document.companyName, ...written };
}
