import { z } from "zod";
import { centsSchema, quantityThousandthsSchema, ratePpmSchema } from "./amounts.ts";
import { lineTextSchema } from "./text.ts";

/** Hour, single item, square foot, square meter, linear foot, and a fixed price for the whole job. */
export const unitSchema = z.enum(["hour", "each", "sq_ft", "sq_m", "linear_ft", "lump_sum"]);
export type Unit = z.infer<typeof unitSchema>;

/**
 * Why a proposed quantity needs a person before the quote can be sent:
 * nobody gave the measure, the number is an assumption, it is unusually
 * large, or the same work is already in the quote.
 */
export const quantityCheckSchema = z.enum(["missing", "not_stated", "unusual", "repeated"]);
export type QuantityCheck = z.infer<typeof quantityCheckSchema>;

export const quoteLineSchema = z.strictObject({
  id: z.string().min(1),
  description: lineTextSchema(500),
  unit: unitSchema,
  quantityThousandths: quantityThousandthsSchema,
  /** `null` means "no price yet", which blocks sending. Zero is a real price: free. */
  unitPriceCents: centsSchema.nullable(),
  /** What the unit costs the contractor. Internal: never shown to the customer. */
  unitCostCents: centsSchema.nullable(),
  /** Set on proposed lines until someone confirms the quantity, which also blocks sending. */
  quantityCheck: quantityCheckSchema.nullable().optional(),
  /** The customer decides whether to add it. It counts in no total until they do. */
  optional: z.boolean().optional(),
});
export type QuoteLine = z.infer<typeof quoteLineSchema>;

/** A discount or deposit: a share of the amount, or a fixed sum. */
export const adjustmentSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("rate"), ratePpm: ratePpmSchema }),
  z.strictObject({ kind: z.literal("fixed"), amountCents: centsSchema }),
]);
export type Adjustment = z.infer<typeof adjustmentSchema>;

export const taxSchema = z.strictObject({
  id: lineTextSchema(100),
  name: lineTextSchema(100),
  ratePpm: ratePpmSchema,
});
export type Tax = z.infer<typeof taxSchema>;

export function hasUniqueIds(items: readonly { readonly id: string }[]): boolean {
  return new Set(items.map((item) => item.id)).size === items.length;
}

/** Whether a line counts in the totals: always, or once the customer has chosen it. */
export function isIncluded(
  line: { readonly id: string; readonly optional?: boolean | undefined },
  chosenLineIds: readonly string[],
): boolean {
  return line.optional !== true || chosenLineIds.includes(line.id);
}

export const quoteInputSchema = z.strictObject({
  lines: z.array(quoteLineSchema).refine(hasUniqueIds, "Line ids must be unique."),
  discount: adjustmentSchema.nullable(),
  taxes: z.array(taxSchema).refine(hasUniqueIds, "Tax ids must be unique."),
  deposit: adjustmentSchema.nullable(),
});
export type QuoteInput = z.infer<typeof quoteInputSchema>;
