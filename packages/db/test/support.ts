import {
  tenantIdSchema,
  type CompanyInput,
  type DraftInput,
  type PriceItemInput,
  type TenantId,
} from "@ai-quotes/domain";
import {
  acceptQuote,
  createCompany,
  createCustomer,
  createPriceItem,
  createQuote,
  createUser,
  type Quote,
  type TenantDatabase,
  type TenantTransaction,
} from "../src/index.ts";

export const NOW = new Date("2026-05-10T15:00:00Z");

export const NO_LIMITS = { callsPerDay: 1_000, microsPerMonth: 1_000_000_000 };

let lastId = 0;
/** Predictable and never repeated within a test file. */
export function newId(): string {
  lastId += 1;
  return `00000000-0000-4000-8000-${lastId.toString(16).padStart(12, "0")}`;
}

export const COMPANY: CompanyInput = {
  name: "Test Renovations",
  locale: "en",
  currency: "USD",
  timeZone: "America/New_York",
  validityDays: 30,
  taxes: [{ id: "t", name: "Tax", ratePpm: 100_000 }],
  deposit: null,
};

export function priceItem(overrides: Partial<PriceItemInput> = {}): PriceItemInput {
  return {
    name: "Paint wall",
    description: "",
    category: "Painting",
    unit: "sq_ft",
    unitPriceCents: 250,
    unitCostCents: 100,
    ...overrides,
  };
}

export interface TestCompany {
  readonly tenantId: TenantId;
  readonly userId: string;
  readonly customerId: string;
  readonly itemId: string;
  readonly actor: { readonly userId: string; readonly now: Date };
  run<T>(work: (tx: TenantTransaction) => Promise<T>): Promise<T>;
}

/** A new company with one owner, one customer and one price item. */
export async function setUpCompany(db: TenantDatabase): Promise<TestCompany> {
  const tenantId = tenantIdSchema.parse(newId());
  const [userId, customerId, itemId] = [newId(), newId(), newId()];
  const run: TestCompany["run"] = (work) => db.withTenant(tenantId, work);
  await run(async (tx) => {
    await createCompany(tx, COMPANY);
    await createUser(tx, { id: userId, name: "Owner", role: "owner" });
    await createCustomer(tx, customerId, {
      name: "Ana Tester",
      email: "ana@example.test",
      phone: "555-0100",
      address: "1 Test Street",
      notes: "",
    });
    await createPriceItem(tx, itemId, priceItem());
  });
  return { tenantId, userId, customerId, itemId, actor: { userId, now: NOW }, run };
}

export function draftOf(quote: Quote, overrides: Partial<DraftInput> = {}): DraftInput {
  return {
    customerId: quote.customerId,
    title: quote.title,
    notes: quote.notes,
    privateNotes: quote.privateNotes,
    validityDays: quote.validityDays,
    discount: quote.discount,
    taxes: quote.taxes,
    deposit: quote.deposit,
    lines: quote.lines.map((line) => ({
      id: line.id,
      priceItemId: line.priceItemId,
      description: line.description,
      unit: line.unit,
      quantityThousandths: line.quantityThousandths,
      unitPriceCents: line.unitPriceCents,
    })),
    ...overrides,
  };
}

/** A line taken from the company's price item: 10 units at the list price. */
export function listLine(company: TestCompany, id = newId()): DraftInput["lines"][number] {
  return {
    id,
    priceItemId: company.itemId,
    description: "Paint wall",
    unit: "sq_ft",
    quantityThousandths: 10_000,
  };
}

/** An acceptance with a typed name and nothing optional. */
export function accept(
  company: TestCompany,
  quoteId: string,
  overrides: Partial<Parameters<typeof acceptQuote>[2]> = {},
  now = NOW,
) {
  const input = { version: 1, chosenLineIds: [], totalCents: 2_750, signerName: "Ana Tester", signature: null, ...overrides };
  return company.run((tx) => acceptQuote(tx, quoteId, input, { userId: null, now }));
}

export function startQuote(company: TestCompany): Promise<Quote> {
  return company.run((tx) =>
    createQuote(tx, newId(), { customerId: company.customerId, title: "Job" }, company.actor),
  );
}
