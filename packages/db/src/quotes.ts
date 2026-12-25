import {
  adjustmentSchema,
  calculateMargin,
  calculateQuote,
  calendarDateIn,
  currencySchema,
  customerDocument,
  draftInputSchema,
  fingerprintText,
  localeSchema,
  quantityCheckSchema,
  QUOTE_STATUSES,
  searchKey,
  taxSchema,
  transition,
  unitSchema,
  type AcceptanceInput,
  type CustomerDocumentSource,
  type DraftInput,
  type DraftLine,
  type Locale,
  type QuoteEvent,
  type QuoteEventType,
  type QuoteInput,
  type QuoteMargin,
  type QuoteStatus,
  type QuoteTotals,
} from "@ai-quotes/domain";
import { z } from "zod";
import { findAcceptance, insertAcceptance, type Acceptance } from "./acceptances.ts";
import { getCompany } from "./companies.ts";
import { getCustomer } from "./customers.ts";
import type { TenantTransaction } from "./database.ts";
import { DataError, TransitionError } from "./errors.ts";
import { sha256Hex } from "./hash.ts";
import { getPriceItem } from "./price-items.ts";
import {
  integerColumn,
  matchesAllWords,
  parseRow,
  parseRows,
  timestampColumn,
  type Page,
  type PageRequest,
} from "./rows.ts";

/** Who did something and when. `userId` is null for the customer and the system. */
export interface Actor {
  readonly userId: string | null;
  readonly now: Date;
}

const lineSchema = z.object({
  id: z.uuid(),
  priceItemId: z.uuid().nullable(),
  description: z.string(),
  unit: unitSchema,
  quantityThousandths: integerColumn,
  unitPriceCents: integerColumn.nullable(),
  unitCostCents: integerColumn.nullable(),
  /** Why the assistant proposed the line. Internal. */
  reason: z.string().nullable(),
  quantityCheck: quantityCheckSchema.nullable(),
  /** The customer decides whether to add it. */
  optional: z.boolean(),
});
export type StoredLine = z.infer<typeof lineSchema>;

const sentPartiesSchema = z.object({
  companyName: z.string(),
  customerName: z.string(),
  customerEmail: z.string().nullable(),
  customerPhone: z.string().nullable(),
  customerAddress: z.string(),
  /** What was sent before there were others is in US dollars. */
  currency: currencySchema.default("USD"),
  /** Where "today" was measured. */
  timeZone: z.string().default("UTC"),
  /** The picture stays the one that was sent, even if the company changes its logo. */
  logo: z.object({ key: z.string(), type: z.string() }).nullable().default(null),
});

const quoteRowSchema = z.object({
  id: z.uuid(),
  number: integerColumn,
  status: z.enum(QUOTE_STATUSES),
  currentVersion: integerColumn,
  revision: integerColumn,
  createdAt: timestampColumn,
  updatedAt: timestampColumn,
});

const versionRowSchema = z.object({
  version: integerColumn,
  customerId: z.uuid(),
  /** The language the customer reads it in. */
  locale: localeSchema,
  title: z.string(),
  notes: z.string(),
  privateNotes: z.string(),
  validityDays: integerColumn,
  discount: adjustmentSchema.nullable(),
  taxes: z.array(taxSchema),
  deposit: adjustmentSchema.nullable(),
  sentAt: timestampColumn.nullable(),
  validUntil: z.string().nullable(),
  /** Company and customer as they were when the version was sent. */
  sentParties: sentPartiesSchema.nullable(),
  /** Hash of everything the customer was offered. `null` until it is sent. */
  fingerprint: z.string().nullable(),
});

/** One version of a quote with its calculated amounts. */
export type Quote = z.infer<typeof quoteRowSchema> &
  z.infer<typeof versionRowSchema> & {
    readonly lines: StoredLine[];
    /** Who accepted this version, and with which optional lines. */
    readonly acceptance: Acceptance | null;
    /** With the optional lines the customer chose, once accepted. */
    readonly totals: QuoteTotals;
    /** Internal. Never shown to the customer or to employees. */
    readonly margin: QuoteMargin | null;
  };

const QUOTE_COLUMNS = `id, number, status, current_version AS "currentVersion", revision,
  created_at AS "createdAt", updated_at AS "updatedAt"`;
const VERSION_COLUMNS = `version, customer_id AS "customerId",
  coalesce(locale, (SELECT locale FROM company)) AS locale, fingerprint, title, notes,
  private_notes AS "privateNotes", validity_days AS "validityDays", discount, taxes, deposit,
  sent_at AS "sentAt", valid_until::text AS "validUntil", sent_parties AS "sentParties"`;
const LINE_COLUMNS = `id, price_item_id AS "priceItemId", description, unit,
  quantity_thousandths AS "quantityThousandths", unit_price_cents AS "unitPriceCents",
  unit_cost_cents AS "unitCostCents", reason, quantity_check AS "quantityCheck", optional`;

function pricingInput(
  content: Pick<DraftInput, "discount" | "taxes" | "deposit">,
  lines: readonly StoredLine[],
): QuoteInput {
  return {
    lines: lines.map((line) => ({
      id: line.id,
      description: line.description,
      unit: line.unit,
      quantityThousandths: line.quantityThousandths,
      unitPriceCents: line.unitPriceCents,
      unitCostCents: line.unitCostCents,
      quantityCheck: line.quantityCheck,
      optional: line.optional,
    })),
    discount: content.discount,
    taxes: content.taxes,
    deposit: content.deposit,
  };
}

/** Reads the quote and holds it until the transaction ends, so changes take turns. */
async function lockQuote(tx: TenantTransaction, id: string) {
  const rows = await tx.query(`SELECT ${QUOTE_COLUMNS} FROM quote WHERE id = $1 FOR UPDATE`, [id]);
  return parseRow(quoteRowSchema, rows);
}

/** Reads a quote, in its current version unless another one is given. */
export async function getQuote(
  tx: TenantTransaction,
  id: string,
  version?: number,
): Promise<Quote> {
  const quote = parseRow(
    quoteRowSchema,
    await tx.query(`SELECT ${QUOTE_COLUMNS} FROM quote WHERE id = $1`, [id]),
  );
  const key = [id, version ?? quote.currentVersion];
  const content = parseRow(
    versionRowSchema,
    await tx.query(
      `SELECT ${VERSION_COLUMNS} FROM quote_version WHERE quote_id = $1 AND version = $2`,
      key,
    ),
  );
  const lines = parseRows(
    lineSchema,
    await tx.query(
      `SELECT ${LINE_COLUMNS} FROM quote_line WHERE quote_id = $1 AND version = $2 ORDER BY position`,
      key,
    ),
  );
  const input = pricingInput(content, lines);
  const acceptance = await findAcceptance(tx, id, content.version);
  const chosen = acceptance?.chosenLineIds ?? [];
  return {
    ...quote,
    ...content,
    lines,
    acceptance,
    totals: calculateQuote(input, chosen),
    margin: calculateMargin(input, chosen),
  };
}

async function requireActiveCustomer(tx: TenantTransaction, id: string): Promise<void> {
  if ((await getCustomer(tx, id)).archived) throw new DataError("customer_archived");
}

/**
 * Fills in what the editor does not send. A line keeps the price and cost it
 * had; only a line that is new, or now points to another item, reads the list.
 */
async function resolveLine(
  tx: TenantTransaction,
  line: DraftLine,
  previous: StoredLine | undefined,
): Promise<StoredLine> {
  const { unitPriceCents, ...rest } = line;
  let source: Pick<StoredLine, "unit" | "unitPriceCents" | "unitCostCents"> | null = null;
  if (previous?.priceItemId === line.priceItemId) source = previous;
  else if (line.priceItemId !== null) {
    const item = await getPriceItem(tx, line.priceItemId);
    if (item.archived) throw new DataError("price_item_archived");
    source = item;
  }
  // A price per hour says nothing about a price per square foot.
  if (source?.unit !== line.unit) source = null;
  return {
    ...rest,
    unitPriceCents: unitPriceCents === undefined ? (source?.unitPriceCents ?? null) : unitPriceCents,
    unitCostCents: source?.unitCostCents ?? null,
    reason: line.reason ?? null,
    quantityCheck: line.quantityCheck ?? null,
    optional: line.optional ?? false,
  };
}

async function insertLines(
  tx: TenantTransaction,
  quoteId: string,
  version: number,
  lines: readonly StoredLine[],
): Promise<void> {
  if (lines.length === 0) return;
  await tx.query(
    `INSERT INTO quote_line (quote_id, version, position, id, price_item_id, description, unit,
       quantity_thousandths, unit_price_cents, unit_cost_cents, reason, quantity_check, optional)
     SELECT $1, $2, position, (line->>'id')::uuid, (line->>'priceItemId')::uuid,
       line->>'description', line->>'unit', (line->>'quantityThousandths')::bigint,
       (line->>'unitPriceCents')::bigint, (line->>'unitCostCents')::bigint,
       line->>'reason', line->>'quantityCheck', (line->>'optional')::boolean
     FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS item (line, position)`,
    [quoteId, version, JSON.stringify(lines)],
  );
}

type VersionContent = Omit<DraftInput, "lines" | "locale"> & { readonly locale: Locale };

/** Writes a draft version and its lines, replacing what the version had. */
async function writeVersion(
  tx: TenantTransaction,
  quoteId: string,
  version: number,
  content: VersionContent,
  lines: readonly StoredLine[],
): Promise<void> {
  const { totalCents } = calculateQuote(pricingInput(content, lines));
  await tx.query(
    `INSERT INTO quote_version (quote_id, version, customer_id, title, notes, private_notes,
       validity_days, discount, taxes, deposit, total_cents, search_text, locale)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11, $12, $13)
     ON CONFLICT (tenant_id, quote_id, version) DO UPDATE SET
       customer_id = excluded.customer_id, title = excluded.title, notes = excluded.notes,
       private_notes = excluded.private_notes, validity_days = excluded.validity_days,
       discount = excluded.discount, taxes = excluded.taxes, deposit = excluded.deposit,
       total_cents = excluded.total_cents, search_text = excluded.search_text,
       locale = excluded.locale`,
    [
      quoteId,
      version,
      content.customerId,
      content.title,
      content.notes,
      content.privateNotes,
      content.validityDays,
      content.discount === null ? null : JSON.stringify(content.discount),
      JSON.stringify(content.taxes),
      content.deposit === null ? null : JSON.stringify(content.deposit),
      totalCents,
      searchKey(content.title),
      content.locale,
    ],
  );
  await tx.query("DELETE FROM quote_line WHERE quote_id = $1 AND version = $2", [quoteId, version]);
  await insertLines(tx, quoteId, version, lines);
}

const HISTORY_TYPES = [
  "created", "duplicated", "sent", "viewed", "accepted", "declined", "expired", "revised",
  "emailed", "reminded", "asked", "answered", "link_revoked",
] as const;
export type HistoryType = (typeof HISTORY_TYPES)[number];

const HISTORY_TYPE: Readonly<Record<QuoteEventType, HistoryType>> = {
  send: "sent",
  view: "viewed",
  accept: "accepted",
  decline: "declined",
  expire: "expired",
  revise: "revised",
};

export async function recordEvent(
  tx: TenantTransaction,
  quoteId: string,
  version: number,
  type: HistoryType,
  actor: Actor,
  note: string | null = null,
): Promise<void> {
  await tx.query(
    "INSERT INTO event (quote_id, version, type, user_id, occurred_at, note) VALUES ($1, $2, $3, $4, $5, $6)",
    [quoteId, version, type, actor.userId, actor.now.toISOString(), note],
  );
}

async function insertQuote(
  tx: TenantTransaction,
  id: string,
  content: VersionContent,
  lines: readonly StoredLine[],
  type: "created" | "duplicated",
  actor: Actor,
): Promise<Quote> {
  // Updating the company row makes simultaneous quotes wait for each other's number.
  const { number } = parseRow(
    z.object({ number: integerColumn }),
    await tx.query(
      `UPDATE company SET next_quote_number = next_quote_number + 1
       RETURNING next_quote_number - 1 AS number`,
    ),
  );
  const now = actor.now.toISOString();
  await tx.query(
    `INSERT INTO quote (id, number, status, current_version, created_at, updated_at)
     VALUES ($1, $2, 'draft', 1, $3, $3)`,
    [id, number, now],
  );
  await writeVersion(tx, id, 1, content, lines);
  await recordEvent(tx, id, 1, type, actor);
  return getQuote(tx, id);
}

/** Starts a draft with the company's usual taxes, deposit and validity. */
export async function createQuote(
  tx: TenantTransaction,
  id: string,
  input: Pick<DraftInput, "customerId" | "title">,
  actor: Actor,
): Promise<Quote> {
  await requireActiveCustomer(tx, input.customerId);
  const company = await getCompany(tx);
  const content = {
    customerId: input.customerId,
    locale: company.locale,
    title: input.title,
    notes: "",
    privateNotes: "",
    validityDays: company.validityDays,
    discount: null,
    taxes: company.taxes,
    deposit: company.deposit,
  };
  return insertQuote(tx, id, content, [], "created", actor);
}

/**
 * Replaces the content of a draft. `revision` is the one the editor loaded: if
 * someone saved in between, nothing is written.
 */
export async function saveDraft(
  tx: TenantTransaction,
  id: string,
  revision: number,
  input: DraftInput,
  actor: Actor,
): Promise<Quote> {
  const { lines: draftLines, locale, ...draft } = draftInputSchema.parse(input);
  const locked = await lockQuote(tx, id);
  if (locked.status !== "draft") throw new DataError("quote_not_editable");
  if (locked.revision !== revision) throw new DataError("changed_by_someone_else");
  const current = await getQuote(tx, id);
  const content = { ...draft, locale: locale ?? current.locale };
  if (content.customerId !== current.customerId) await requireActiveCustomer(tx, content.customerId);

  const previous = new Map(current.lines.map((line) => [line.id, line]));
  const lines: StoredLine[] = [];
  for (const line of draftLines) lines.push(await resolveLine(tx, line, previous.get(line.id)));

  await writeVersion(tx, id, locked.currentVersion, content, lines);
  await tx.query("UPDATE quote SET revision = revision + 1, updated_at = $1 WHERE id = $2", [
    actor.now.toISOString(),
    id,
  ]);
  return getQuote(tx, id);
}

function contentOf(quote: Quote): VersionContent {
  return {
    customerId: quote.customerId,
    locale: quote.locale,
    title: quote.title,
    notes: quote.notes,
    privateNotes: quote.privateNotes,
    validityDays: quote.validityDays,
    discount: quote.discount,
    taxes: quote.taxes,
    deposit: quote.deposit,
  };
}

/** Copies the current version into a new draft with its own number and the same prices. */
export async function duplicateQuote(
  tx: TenantTransaction,
  sourceId: string,
  ids: { readonly id: string; readonly newLineId: () => string },
  actor: Actor,
): Promise<Quote> {
  const source = await getQuote(tx, sourceId);
  await requireActiveCustomer(tx, source.customerId);
  const lines = source.lines.map((line) => ({ ...line, id: ids.newLineId() }));
  return insertQuote(tx, ids.id, contentOf(source), lines, "duplicated", actor);
}

/** Accepting is not here because it needs a record of who and what: see `acceptQuote`. */
export interface ChangeRequest {
  readonly type: Exclude<QuoteEventType, "accept">;
  readonly version: number;
  /** Why, in the customer's words. */
  readonly note?: string;
}

/**
 * What a sent version offers the customer, exactly as it was sent.
 *
 * @throws {DataError} `quote_not_sent` while it is a draft.
 */
export function customerSource(quote: Quote): CustomerDocumentSource {
  const { sentAt, sentParties } = quote;
  if (sentAt === null || sentParties === null) throw new DataError("quote_not_sent");
  return {
    locale: quote.locale,
    currency: sentParties.currency,
    companyName: sentParties.companyName,
    customerName: sentParties.customerName,
    customerAddress: sentParties.customerAddress,
    number: quote.number,
    version: quote.version,
    title: quote.title,
    notes: quote.notes,
    sentOn: calendarDateIn(sentParties.timeZone, sentAt),
    validUntil: quote.validUntil,
    validityDays: quote.validityDays,
    lines: quote.lines,
    discount: quote.discount,
    taxes: quote.taxes,
    deposit: quote.deposit,
  };
}

/** Calculated again from what is stored, so it also shows if something was changed behind the app. */
export function fingerprintOf(quote: Quote): Promise<string> {
  return sha256Hex(fingerprintText(customerSource(quote), quote.sentParties?.logo?.key ?? null));
}

/**
 * Applies a lifecycle event: send, view, decline, expire or revise.
 *
 * A repeated event returns the quote as it is and records nothing.
 *
 * @throws {TransitionError} when the lifecycle does not allow it.
 */
export function changeQuote(
  tx: TenantTransaction,
  id: string,
  change: ChangeRequest,
  actor: Actor,
): Promise<Quote> {
  return applyChange(tx, id, change, actor);
}

async function applyChange(
  tx: TenantTransaction,
  id: string,
  change: Omit<ChangeRequest, "type"> & { readonly type: QuoteEventType },
  actor: Actor,
): Promise<Quote> {
  const locked = await lockQuote(tx, id);
  const quote = await getQuote(tx, id);
  const company = await getCompany(tx);
  const base = {
    version: change.version,
    today: calendarDateIn(company.timeZone, actor.now),
  };
  const event: QuoteEvent =
    change.type === "send"
      ? { ...base, type: "send", validityDays: quote.validityDays, issues: quote.totals.issues }
      : { ...base, type: change.type };
  const result = transition(
    { status: locked.status, version: locked.currentVersion, validUntil: quote.validUntil },
    event,
  );
  if (result.outcome === "rejected") throw new TransitionError(result.reason);
  if (result.outcome === "unchanged") return quote;

  if (change.type === "send") {
    // Whatever the customer ends up choosing has to be an amount that can be written.
    calculateQuote(pricingInput(quote, quote.lines), quote.lines.map((line) => line.id));
    const customer = await getCustomer(tx, quote.customerId);
    const parties: z.infer<typeof sentPartiesSchema> = {
      companyName: company.name,
      customerName: customer.name,
      customerEmail: customer.email,
      customerPhone: customer.phone,
      customerAddress: customer.address,
      currency: company.currency,
      timeZone: company.timeZone,
      logo: company.logo,
    };
    const fingerprint = await fingerprintOf({
      ...quote,
      sentAt: actor.now,
      validUntil: result.state.validUntil,
      sentParties: parties,
    });
    // The list shows the name as it was sent, so the search has to find it too.
    await tx.query(
      `UPDATE quote_version SET sent_at = $1, valid_until = $2::date, sent_parties = $3::jsonb,
         search_text = $6, fingerprint = $7
       WHERE quote_id = $4 AND version = $5`,
      [
        actor.now.toISOString(),
        result.state.validUntil,
        JSON.stringify(parties),
        id,
        quote.version,
        searchKey(`${quote.title} ${customer.name}`),
        fingerprint,
      ],
    );
  }
  if (change.type === "revise") {
    await writeVersion(tx, id, result.state.version, contentOf(quote), quote.lines);
  }
  await tx.query(
    `UPDATE quote SET status = $1, current_version = $2, revision = revision + 1, updated_at = $3
     WHERE id = $4`,
    [result.state.status, result.state.version, actor.now.toISOString(), id],
  );
  await recordEvent(tx, id, change.version, HISTORY_TYPE[change.type], actor, change.note ?? null);
  return getQuote(tx, id);
}

/**
 * Sends the draft exactly as the contractor reviewed it: if someone saved it
 * again in the meantime, nothing is sent. Repeating it returns the quote.
 *
 * @throws {TransitionError} when something is still missing.
 * @throws {DataError} `changed_by_someone_else`.
 */
export async function sendQuote(
  tx: TenantTransaction,
  id: string,
  reviewed: { readonly version: number; readonly revision: number },
  actor: Actor,
): Promise<{ readonly quote: Quote; readonly isNew: boolean }> {
  const locked = await lockQuote(tx, id);
  const isNew = locked.status === "draft" && locked.currentVersion === reviewed.version;
  if (isNew && locked.revision !== reviewed.revision) throw new DataError("changed_by_someone_else");
  return { quote: await applyChange(tx, id, { type: "send", version: reviewed.version }, actor), isNew };
}

/** Whoever answers has seen the quote, even if the page could not say so before. */
async function markViewed(tx: TenantTransaction, id: string, version: number, actor: Actor): Promise<void> {
  const { status, currentVersion } = await lockQuote(tx, id);
  if (status === "sent" && currentVersion === version) await applyChange(tx, id, { type: "view", version }, actor);
}

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/**
 * Accepts one exact version, with the optional lines the customer chose. The
 * state, the record and the event are written together or not at all.
 *
 * Repeating the same acceptance returns it. The total is calculated here; the
 * one the customer saw only serves to refuse when they do not agree.
 *
 * @throws {TransitionError} when the lifecycle does not allow it.
 * @throws {DataError} `already_accepted`, `total_changed` or `version_altered`.
 */
export async function acceptQuote(
  tx: TenantTransaction,
  id: string,
  input: AcceptanceInput & { readonly version: number },
  actor: Actor,
): Promise<{ readonly quote: Quote; readonly isNew: boolean }> {
  const { version, chosenLineIds, signerName, signature } = input;
  await lockQuote(tx, id);
  const offered = await getQuote(tx, id, version);
  if (offered.acceptance !== null) {
    const { acceptance } = offered;
    const isRepeat =
      acceptance.signerName === signerName &&
      JSON.stringify(acceptance.signature) === JSON.stringify(signature) &&
      sameIds(acceptance.chosenLineIds, chosenLineIds);
    if (!isRepeat) throw new DataError("already_accepted");
    return { quote: offered, isNew: false };
  }
  await markViewed(tx, id, version, actor);
  await applyChange(tx, id, { type: "accept", version }, actor);

  const { totalCents } = customerDocument(customerSource(offered), chosenLineIds).totals;
  if (totalCents !== input.totalCents) throw new DataError("total_changed");
  const fingerprint = await fingerprintOf(offered);
  if (offered.fingerprint !== null && offered.fingerprint !== fingerprint) throw new DataError("version_altered");
  await insertAcceptance(tx, {
    quoteId: id, version, signerName, signature, chosenLineIds, totalCents, fingerprint, acceptedAt: actor.now,
  });
  return { quote: await getQuote(tx, id), isNew: true };
}

export async function declineQuote(
  tx: TenantTransaction,
  id: string,
  input: { readonly version: number; readonly reason: string },
  actor: Actor,
): Promise<Quote> {
  await markViewed(tx, id, input.version, actor);
  return applyChange(tx, id, { type: "decline", version: input.version, note: input.reason }, actor);
}

/** Closes up to `limit` quotes whose last valid day has passed, the oldest first. Returns how many. */
export async function expireQuotes(tx: TenantTransaction, now: Date, limit: number): Promise<number> {
  const { timeZone } = await getCompany(tx);
  const past = parseRows(
    z.object({ id: z.uuid(), version: integerColumn }),
    await tx.query(
      `SELECT q.id, q.current_version AS version FROM quote q
       JOIN quote_version v ON v.tenant_id = q.tenant_id AND v.quote_id = q.id AND v.version = q.current_version
       WHERE q.status IN ('sent', 'viewed') AND v.valid_until < $1::date
       ORDER BY q.number LIMIT $2 FOR UPDATE OF q`,
      [calendarDateIn(timeZone, now), limit],
    ),
  );
  for (const { id, version } of past) {
    await applyChange(tx, id, { type: "expire", version }, { userId: null, now });
  }
  return past.length;
}

const summarySchema = z.object({
  id: z.uuid(),
  number: integerColumn,
  status: z.enum(QUOTE_STATUSES),
  version: integerColumn,
  title: z.string(),
  customerId: z.uuid(),
  customerName: z.string(),
  totalCents: integerColumn,
  validUntil: z.string().nullable(),
  updatedAt: timestampColumn,
  /** Questions of the customer that nobody has answered yet. */
  openQuestions: integerColumn,
});
export type QuoteSummary = z.infer<typeof summarySchema>;

/** What was agreed, once accepted: the optional lines that were chosen are in it. */
const AGREED_TOTAL = `coalesce(
  (SELECT a.total_cents FROM acceptance a
   WHERE (a.tenant_id, a.quote_id, a.version) = (v.tenant_id, v.quote_id, v.version)),
  v.total_cents)`;

export interface QuoteFilter {
  readonly search: string;
  readonly status: QuoteStatus | null;
  readonly customerId: string | null;
}

/** Newest first. The search looks at the title, the customer and the number, with or without `#`. */
export async function listQuotes(
  tx: TenantTransaction,
  filter: QuoteFilter,
  page: PageRequest,
): Promise<Page<QuoteSummary>> {
  const from = `
    FROM quote q
    JOIN quote_version v ON v.tenant_id = q.tenant_id AND v.quote_id = q.id AND v.version = q.current_version
    JOIN customer c ON c.tenant_id = v.tenant_id AND c.id = v.customer_id
    WHERE ($1::text IS NULL OR q.status = $1)
      AND ($2::uuid IS NULL OR v.customer_id = $2)
      AND ${matchesAllWords("$3", "(q.number || ' ' || v.search_text || ' ' || c.search_text)")}`;
  const words = searchKey(filter.search.replace(/#(?=\d)/g, ""));
  const params = [filter.status, filter.customerId, words];
  const items = await tx.query(
    `SELECT q.id, q.number, q.status, v.version, v.title, v.customer_id AS "customerId",
       coalesce(v.sent_parties->>'customerName', c.name) AS "customerName",
       ${AGREED_TOTAL} AS "totalCents", v.valid_until::text AS "validUntil",
       q.updated_at AS "updatedAt",
       (SELECT count(*) FROM question u WHERE u.tenant_id = q.tenant_id AND u.quote_id = q.id
          AND u.answer IS NULL) AS "openQuestions"
     ${from} ORDER BY q.number DESC LIMIT $4 OFFSET $5`,
    [...params, page.limit, page.offset],
  );
  const count = await tx.query(`SELECT count(*) AS total ${from}`, params);
  return {
    items: parseRows(summarySchema, items),
    total: parseRow(z.object({ total: integerColumn }), count).total,
  };
}

export type QuoteSummaryByStatus = Readonly<
  Record<QuoteStatus, { readonly count: number; readonly totalCents: number }>
>;

/** How many quotes are in each status and what they add up to, in their current version. */
export async function summarizeQuotes(tx: TenantTransaction): Promise<QuoteSummaryByStatus> {
  const rows = parseRows(
    z.object({ status: z.enum(QUOTE_STATUSES), count: integerColumn, totalCents: integerColumn }),
    await tx.query(
      `SELECT q.status, count(*) AS count, sum(${AGREED_TOTAL}) AS "totalCents"
       FROM quote q
       JOIN quote_version v ON v.tenant_id = q.tenant_id AND v.quote_id = q.id AND v.version = q.current_version
       GROUP BY q.status`,
    ),
  );
  const byStatus = new Map(rows.map((row) => [row.status, row]));
  return Object.fromEntries(
    QUOTE_STATUSES.map((status) => {
      const row = byStatus.get(status);
      return [status, { count: row?.count ?? 0, totalCents: row?.totalCents ?? 0 }];
    }),
  ) as QuoteSummaryByStatus;
}

/** Holds a draft until the transaction ends, so nothing is sent while it changes. */
export async function lockDraft(tx: TenantTransaction, id: string): Promise<void> {
  if ((await lockQuote(tx, id)).status !== "draft") throw new DataError("quote_not_editable");
}

const eventSchema = z.object({
  version: integerColumn,
  type: z.enum(HISTORY_TYPES),
  userName: z.string().nullable(),
  /** The reason of whoever declined. */
  note: z.string().nullable(),
  occurredAt: timestampColumn,
});
export type HistoryEntry = z.infer<typeof eventSchema>;

/** What happened to a quote, oldest first. */
export async function listHistory(tx: TenantTransaction, quoteId: string): Promise<HistoryEntry[]> {
  await getQuote(tx, quoteId);
  return parseRows(
    eventSchema,
    await tx.query(
      `SELECT e.version, e.type, u.name AS "userName", e.note, e.occurred_at AS "occurredAt"
       FROM event e LEFT JOIN "user" u ON u.tenant_id = e.tenant_id AND u.id = e.user_id
       WHERE e.quote_id = $1 ORDER BY e.sequence`,
      [quoteId],
    ),
  );
}
