import type { DraftModel, ListItem, PreparedRequest, RawLine } from "../src/index.ts";
import { checkProposal, prepareRequest } from "../src/index.ts";

/** The price and cost are here to prove that they never reach a model. */
export const ITEMS = [
  { name: "Paint walls", unit: "sq_ft", category: "Painting", price: 23_987, cost: 11_983 },
  { name: "Install toilet", unit: "each", category: "Bathroom", price: 38_761, cost: 22_549 },
  { name: "Install baseboard", unit: "linear_ft", category: "Carpentry", price: 72_533, cost: 38_047 },
  { name: "Electrician", unit: "hour", category: "Trades", price: 11_579, cost: 76_129 },
  { name: "Build deck", unit: "sq_m", category: "Exterior", price: 42_073, cost: 27_541 },
  { name: "Permit handling", unit: "lump_sum", category: "General", price: 27_509, cost: 12_037 },
].map(({ price, cost, ...item }, index) => ({
  ...item,
  id: `00000000-0000-4000-8000-00000000000${String(index)}`,
  description: "",
  unitPriceCents: price,
  unitCostCents: cost,
})) as (ListItem & { unitPriceCents: number; unitCostCents: number })[];

export function prepare(job: string, items: readonly ListItem[] = ITEMS): PreparedRequest {
  return prepareRequest({ locale: "en", job, items, photos: [] });
}

export function rawLine(changes: Partial<RawLine> = {}): RawLine {
  return {
    item: "i2", description: "Toilet", unit: "each", measure: "amount", amount: 1, length: null, width: null,
    height: null, count: null, evidence: "Replace the toilet", reason: "It was asked for.", ...changes,
  };
}

/** Checks one line that a model could answer for that job. */
export function checkOne(job: string, line: Partial<RawLine>) {
  const { lines } = checkProposal({ lines: [rawLine(line)], questions: [] }, prepare(job));
  return lines[0];
}

export function scriptedModel(output: unknown): DraftModel & { readonly requests: unknown[] } {
  const requests: unknown[] = [];
  return {
    id: "scripted",
    kind: "live",
    seesPhotos: true,
    maxCostMicros: () => 100,
    requests,
    propose: (request) => {
      requests.push(request);
      return Promise.resolve({ output, usage: { inputTokens: 7, outputTokens: 3, costMicros: 42 } });
    },
  };
}
