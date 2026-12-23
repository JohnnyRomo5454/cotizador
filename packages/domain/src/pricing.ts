import { applyRate, priceQuantity, toExactNumber } from "./amounts.ts";
import { isIncluded, quoteInputSchema, type Adjustment, type QuoteInput, type Tax } from "./quote-input.ts";

/** Something the contractor must fix before the quote can be sent. */
export type QuoteIssue =
  | { readonly code: "no_lines" }
  /** Without a line that is always included, the customer could accept nothing at all. */
  | { readonly code: "only_optional_lines" }
  | { readonly code: "line_without_price"; readonly lineId: string }
  | { readonly code: "quantity_to_confirm"; readonly lineId: string }
  | { readonly code: "discount_exceeds_subtotal" };

export interface QuoteTotals {
  /** Every line, chosen or not. `totalCents` is `null` for a line with no price. */
  readonly lines: readonly { readonly id: string; readonly totalCents: number | null }[];
  /** Sum of the lines that are included. */
  readonly subtotalCents: number;
  readonly discountCents: number;
  /** Subtotal minus discount. Every tax is calculated on this amount. */
  readonly netCents: number;
  readonly taxes: readonly (Tax & { readonly amountCents: number })[];
  readonly totalCents: number;
  readonly suggestedDepositCents: number;
  /** Empty when the quote is ready to send. */
  readonly issues: readonly QuoteIssue[];
}

function sum(amounts: readonly bigint[]): bigint {
  return amounts.reduce((total, amount) => total + amount, 0n);
}

function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

function adjustmentAmount(adjustment: Adjustment | null, base: bigint): bigint {
  if (adjustment === null) return 0n;
  return adjustment.kind === "rate"
    ? applyRate(base, adjustment.ratePpm)
    : BigInt(adjustment.amountCents);
}

/**
 * Calculates everything the customer sees.
 *
 * Order: round each line, add them up, subtract the discount, then calculate
 * each tax on that same amount. Taxes do not compound.
 *
 * Optional lines have an amount of their own but only the ones in
 * `chosenLineIds` are added.
 *
 * The result carries no cost or margin, so it is safe to show to a customer.
 *
 * @throws {z.ZodError} when the input is malformed, including negative amounts.
 * @throws {AmountTooLargeError} when a result cannot be stored exactly.
 */
export function calculateQuote(input: QuoteInput, chosenLineIds: readonly string[] = []): QuoteTotals {
  const quote = quoteInputSchema.parse(input);
  const issues: QuoteIssue[] = [];
  if (quote.lines.length === 0) issues.push({ code: "no_lines" });
  else if (quote.lines.every((line) => line.optional === true)) issues.push({ code: "only_optional_lines" });

  const lines = quote.lines.map((line) => {
    if ((line.quantityCheck ?? null) !== null) issues.push({ code: "quantity_to_confirm", lineId: line.id });
    if (line.unitPriceCents === null) {
      issues.push({ code: "line_without_price", lineId: line.id });
      return { id: line.id, total: null };
    }
    return { id: line.id, total: priceQuantity(line.unitPriceCents, line.quantityThousandths) };
  });

  const included = quote.lines.map((line) => isIncluded(line, chosenLineIds));
  const subtotal = sum(lines.map((line, index) => (included[index] === true ? (line.total ?? 0n) : 0n)));
  const requestedDiscount = adjustmentAmount(quote.discount, subtotal);
  if (requestedDiscount > subtotal) issues.push({ code: "discount_exceeds_subtotal" });
  // The total never goes below zero, even while the contractor is still editing.
  const discount = min(requestedDiscount, subtotal);
  const net = subtotal - discount;

  const taxes = quote.taxes.map((tax) => ({ tax, amount: applyRate(net, tax.ratePpm) }));
  const total = net + sum(taxes.map(({ amount }) => amount));
  // A company's usual fixed deposit can be more than a small job is worth.
  const deposit = min(adjustmentAmount(quote.deposit, total), total);

  return {
    lines: lines.map(({ id, total: lineTotal }) => ({
      id,
      totalCents: lineTotal === null ? null : toExactNumber(lineTotal),
    })),
    subtotalCents: toExactNumber(subtotal),
    discountCents: toExactNumber(discount),
    netCents: toExactNumber(net),
    taxes: taxes.map(({ tax, amount }) => ({ ...tax, amountCents: toExactNumber(amount) })),
    totalCents: toExactNumber(total),
    suggestedDepositCents: toExactNumber(deposit),
    issues,
  };
}
