import type { QuoteInput, QuoteLine } from "../src/index.ts";

export function line(overrides: Partial<QuoteLine> = {}): QuoteLine {
  return {
    id: "line-1",
    description: "Interior painting",
    unit: "sq_ft",
    quantityThousandths: 1_000,
    unitPriceCents: 10_000,
    unitCostCents: null,
    ...overrides,
  };
}

export function quote(overrides: Partial<QuoteInput> = {}): QuoteInput {
  return { lines: [line()], discount: null, taxes: [], deposit: null, ...overrides };
}
