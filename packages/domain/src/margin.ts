import {
  centsSchema,
  divideHalfUp,
  PPM_PER_WHOLE,
  priceQuantity,
  ratePpmSchema,
  toExactNumber,
} from "./amounts.ts";
import { calculateQuote } from "./pricing.ts";
import { isIncluded, type QuoteInput } from "./quote-input.ts";

/** Internal figures for the contractor. Never send these to a customer. */
export interface QuoteMargin {
  readonly costCents: number;
  /** Net amount minus cost, before taxes. Negative when the job loses money. */
  readonly marginCents: number;
  /** Margin as a share of the net amount. `null` when the net amount is zero. */
  readonly marginPpm: number | null;
}

/**
 * Calculates what the contractor keeps, after the discount and before taxes.
 *
 * Returns `null` when any line lacks a price or a cost: a margin that ignores
 * unknown costs would look better than it is. Optional lines count once chosen.
 */
export function calculateMargin(input: QuoteInput, chosenLineIds: readonly string[] = []): QuoteMargin | null {
  const { netCents } = calculateQuote(input, chosenLineIds);
  const lines = input.lines.filter((line) => isIncluded(line, chosenLineIds));
  if (lines.length === 0) return null;

  let cost = 0n;
  for (const line of lines) {
    if (line.unitPriceCents === null || line.unitCostCents === null) return null;
    cost += priceQuantity(line.unitCostCents, line.quantityThousandths);
  }

  const net = BigInt(netCents);
  const margin = net - cost;
  return {
    costCents: toExactNumber(cost),
    marginCents: toExactNumber(margin),
    marginPpm: net === 0n ? null : toExactNumber(divideHalfUp(margin * PPM_PER_WHOLE, net)),
  };
}

const targetMarginPpmSchema = ratePpmSchema.max(Number(PPM_PER_WHOLE) - 1);

/**
 * Unit price that leaves the given margin on top of a cost.
 *
 * Margin is a share of the price, not of the cost: a cost of $75 with a 25 %
 * margin gives $100. A margin of 100 % has no answer and is rejected.
 */
export function priceForMargin(unitCostCents: number, marginPpm: number): number {
  const cost = BigInt(centsSchema.parse(unitCostCents));
  const share = PPM_PER_WHOLE - BigInt(targetMarginPpmSchema.parse(marginPpm));
  return toExactNumber(divideHalfUp(cost * PPM_PER_WHOLE, share));
}
