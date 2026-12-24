import { customerDocument, reminderDate, tenantIdSchema, type Locale, type TenantId } from "@ai-quotes/domain";
import { createCompany, createUser } from "./companies.ts";
import { createCustomer } from "./customers.ts";
import type { TenantDatabase, TenantTransaction } from "./database.ts";
import {
  DEMO_COMPANY,
  DEMO_CUSTOMERS,
  DEMO_PRICES,
  DEMO_QUOTES,
  DEMO_USERS,
  type DemoQuote,
} from "./demo-data.ts";
import { DEMO_SPANISH } from "./demo-data-es.ts";
import { createPriceItem, type PriceItem } from "./price-items.ts";
import { queueMail } from "./mail.ts";
import { askQuestion } from "./questions.ts";
import { acceptQuote, changeQuote, createQuote, customerSource, saveDraft, type Actor, type Quote } from "./quotes.ts";

export const DEMO_TENANT_ID: TenantId = tenantIdSchema.parse("de300000-0000-4000-8000-000000000001");

const MS_PER_DAY = 86_400_000;

export interface SeedOptions {
  readonly now: Date;
  readonly newId: () => string;
  /** Another company with the same sample data. Defaults to the demo company. */
  readonly tenantId?: TenantId;
  /** Language of the prices, the jobs and the documents. English unless said. */
  readonly locale?: Locale;
}

type Say = (text: string) => string;

/**
 * Creates the sample company with its price list, customers and quotes. Does
 * nothing when it already exists, so it is safe on every start.
 */
export async function seedDemo(database: TenantDatabase, options: SeedOptions): Promise<void> {
  const { now, newId, locale = "en" } = options;
  const say: Say = (text) => (locale === "es" ? (DEMO_SPANISH[text] ?? text) : text);
  const company = { ...DEMO_COMPANY, locale, taxes: DEMO_COMPANY.taxes.map((tax) => ({ ...tax, name: say(tax.name) })) };
  await database.withTenant(options.tenantId ?? DEMO_TENANT_ID, async (tx) => {
    if (!(await createCompany(tx, company))) return;

    const users = DEMO_USERS.map((user) => ({ id: newId(), ...user }));
    for (const user of users) await createUser(tx, user);
    const ownerId = users.find((user) => user.role === "owner")?.id ?? null;

    const items = new Map<string, PriceItem>();
    for (const [category, prices] of Object.entries(DEMO_PRICES)) {
      for (const [name, unit, unitPriceCents, unitCostCents] of prices) {
        const input = { name: say(name), description: "", category: say(category), unit, unitPriceCents, unitCostCents };
        items.set(name, await createPriceItem(tx, newId(), input));
      }
    }
    const customerIds: string[] = [];
    for (const input of DEMO_CUSTOMERS) {
      customerIds.push((await createCustomer(tx, newId(), input)).id);
    }
    for (const sample of DEMO_QUOTES) {
      const customerId = customerIds[sample.customer];
      if (customerId === undefined) throw new RangeError(`No customer for "${sample.title}"`);
      await seedQuote(tx, sample, { customerId, ownerId, items, say, now, newId });
    }
  });
}

interface SeedContext {
  readonly customerId: string;
  readonly ownerId: string | null;
  /** By their English name. */
  readonly items: ReadonlyMap<string, PriceItem>;
  readonly say: Say;
  readonly now: Date;
  readonly newId: () => string;
}

async function seedQuote(tx: TenantTransaction, sample: DemoQuote, context: SeedContext) {
  const { customerId, ownerId, items, say, newId } = context;
  const at = (daysAgo: number) => new Date(context.now.getTime() - daysAgo * MS_PER_DAY);
  const author = { userId: ownerId, now: at(sample.daysAgo) };

  const draft = await createQuote(tx, newId(), { customerId, title: say(sample.title) }, author);
  let quote = await saveDraft(
    tx,
    draft.id,
    draft.revision,
    {
      customerId,
      title: say(sample.title),
      notes: say(sample.notes ?? ""),
      privateNotes: say(sample.privateNotes ?? ""),
      validityDays: draft.validityDays,
      taxes: draft.taxes,
      deposit: draft.deposit,
      discount: sample.discountPpm === undefined ? null : { kind: "rate", ratePpm: sample.discountPpm },
      lines: sample.lines.map(([name, quantityThousandths]) => {
        const item = items.get(name);
        return {
          id: newId(),
          priceItemId: item?.id ?? null,
          description: say(name),
          unit: item?.unit ?? "each",
          quantityThousandths,
          optional: sample.optional?.[name] !== undefined,
        };
      }),
    },
    author,
  );
  for (const [type, daysAgo] of sample.story) {
    const byContractor = type === "send" || type === "revise";
    const actor = { userId: byContractor ? ownerId : null, now: at(daysAgo) };
    quote =
      type === "accept"
        ? await accept(tx, quote, sample, say, actor)
        : await changeQuote(tx, quote.id, { type, version: quote.currentVersion }, actor);
  }

  const isOpen = quote.status === "sent" || quote.status === "viewed";
  const recipient = quote.sentParties?.customerEmail ?? null;
  if (!isOpen || recipient === null) return;
  const { sentOn, validUntil } = customerSource(quote);
  const dueOn = sentOn === null || validUntil === null ? null : reminderDate(sentOn, validUntil);
  const { id: quoteId, version } = quote;
  if (dueOn !== null) {
    await queueMail(tx, { id: newId(), quoteId, version, kind: "reminder", questionId: null, recipient, dueOn }, context.now);
  }
  if (sample.question !== undefined) {
    await askQuestion(tx, { id: newId(), quoteId, version, text: say(sample.question) }, at(1));
  }
}

async function accept(tx: TenantTransaction, quote: Quote, sample: DemoQuote, say: Say, actor: Actor): Promise<Quote> {
  const wanted = new Set(Object.entries(sample.optional ?? {}).flatMap(([name, isChosen]) => (isChosen ? [say(name)] : [])));
  const chosenLineIds = quote.lines.filter((line) => wanted.has(line.description)).map((line) => line.id);
  const { totalCents } = customerDocument(customerSource(quote), chosenLineIds).totals;
  const signerName = quote.sentParties?.customerName ?? "";
  const input = { version: quote.version, chosenLineIds, totalCents, signerName, signature: null };
  return (await acceptQuote(tx, quote.id, input, actor)).quote;
}
