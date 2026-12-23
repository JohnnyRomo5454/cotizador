import { createPublicLink, DataError, fingerprintOf, customerSource, type Quote, type TenantTransaction } from "@ai-quotes/db";
import { customerDocument, type TenantId } from "@ai-quotes/domain";
import type { AppDependencies } from "./context.ts";
import { createToken, hashToken } from "./tokens.ts";

/** A link keeps working this long after the last valid day, so the customer can still read what was agreed. */
const DAYS_AFTER_VALIDITY = 90;
const MS_PER_DAY = 86_400_000;

/**
 * Makes a new link to the current version of a quote. Only here is the whole
 * address known: what is stored cannot open anything.
 *
 * @throws {DataError} `quote_not_sent` while there is nothing to show.
 */
export async function createLink(
  deps: AppDependencies,
  tx: TenantTransaction,
  tenantId: TenantId,
  quote: Quote,
): Promise<string> {
  if (quote.sentAt === null || quote.validUntil === null) throw new DataError("quote_not_sent");
  const token = createToken(tenantId, deps.randomBytes);
  const lastDay = Math.max(Date.parse(`${quote.validUntil}T00:00:00Z`), deps.now().getTime());
  await createPublicLink(tx, {
    id: deps.newId(),
    quoteId: quote.id,
    version: quote.version,
    tokenHash: await hashToken(token),
    createdAt: deps.now(),
    expiresAt: new Date(lastDay + DAYS_AFTER_VALIDITY * MS_PER_DAY),
  });
  return deps.publicUrl(token);
}

/**
 * What the customer was offered, and what they chose if they accepted it.
 *
 * @throws {DataError} `version_altered` if it is no longer what was sent.
 */
export async function sentVersion(quote: Quote) {
  const source = customerSource(quote);
  const fingerprint = await fingerprintOf(quote);
  if (quote.fingerprint !== null && quote.fingerprint !== fingerprint) throw new DataError("version_altered");
  return {
    source,
    document: customerDocument(source, quote.acceptance?.chosenLineIds ?? []),
    fingerprint,
    timeZone: quote.sentParties?.timeZone ?? "UTC",
    logo: quote.sentParties?.logo ?? null,
  };
}

/**
 * @param trial Optional items someone is considering. Once the quote is accepted, only what was accepted counts.
 * @throws {UnknownOptionError} when one of them is not an optional item of the quote.
 */
export async function printQuote(
  deps: AppDependencies,
  quote: Quote,
  trial: readonly string[] = [],
): Promise<{ bytes: Uint8Array; name: string }> {
  const { source, document: sent, fingerprint, timeZone, logo } = await sentVersion(quote);
  const document = quote.acceptance === null ? customerDocument(source, trial) : sent;
  const picture = logo === null ? null : await deps.files.get(logo.key);
  const bytes = await deps.renderPdf({
    document,
    fingerprint,
    timeZone,
    sentAt: quote.sentAt ?? quote.createdAt,
    acceptance: quote.acceptance,
    logo: logo === null || picture === null ? null : { bytes: picture, type: logo.type },
  });
  return { bytes, name: `quote-${String(quote.number)}-v${String(quote.version)}.pdf` };
}
