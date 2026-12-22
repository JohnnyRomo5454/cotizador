import { z } from "zod";
import { centsSchema } from "./amounts.ts";
import { unitSchema } from "./quote-input.ts";
import { lineTextSchema, longTextSchema, nameKey } from "./text.ts";

/** An entry of the contractor's price list. */
export const priceItemInputSchema = z.strictObject({
  name: lineTextSchema(200),
  description: longTextSchema(1_000).default(""),
  category: longTextSchema(100).default(""),
  unit: unitSchema,
  unitPriceCents: centsSchema,
  unitCostCents: centsSchema.nullable().default(null),
});
export type PriceItemInput = z.infer<typeof priceItemInputSchema>;

/** Two active items may share a name only when they are sold by different units. */
export function priceItemKey(item: Pick<PriceItemInput, "name" | "unit">): string {
  return `${item.unit}:${nameKey(item.name)}`;
}
