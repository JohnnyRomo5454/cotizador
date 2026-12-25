import { z } from "zod";
import { quantityThousandthsSchema, centsSchema } from "./amounts.ts";
import { currencySchema } from "./currency.ts";
import { adjustmentSchema, hasUniqueIds, quantityCheckSchema, taxSchema, unitSchema } from "./quote-input.ts";
import { lineTextSchema, longTextSchema } from "./text.ts";
import { isKnownTimeZone, validityDaysSchema } from "./validity.ts";

export const MAX_QUOTE_LINES = 500;

export const localeSchema = z.enum(["en", "es"]);
export type Locale = z.infer<typeof localeSchema>;

export const roleSchema = z.enum(["owner", "employee"]);
export type Role = z.infer<typeof roleSchema>;

const taxesSchema = z.array(taxSchema).max(10).refine(hasUniqueIds, "Tax ids must be unique.");

/** Company settings. Taxes, deposit and validity are the starting point of each new quote. */
export const companyInputSchema = z.strictObject({
  name: lineTextSchema(200),
  locale: localeSchema,
  /** Chosen before the first quote: amounts are never converted. */
  currency: currencySchema,
  timeZone: z.string().max(100).refine(isKnownTimeZone, "Unknown time zone."),
  validityDays: validityDaysSchema,
  taxes: taxesSchema,
  deposit: adjustmentSchema.nullable(),
});
export type CompanyInput = z.infer<typeof companyInputSchema>;

export const customerInputSchema = z.strictObject({
  name: lineTextSchema(200),
  email: z.email().max(254).nullable().default(null),
  phone: lineTextSchema(40).nullable().default(null),
  address: longTextSchema(500).default(""),
  notes: longTextSchema(5_000).default(""),
});
export type CustomerInput = z.infer<typeof customerInputSchema>;

/**
 * A line as the contractor edits it. The cost is not accepted here: it is
 * copied from the price list, so an employee can edit a quote without seeing it.
 */
export const draftLineSchema = z.strictObject({
  id: z.uuid(),
  priceItemId: z.uuid().nullable().default(null),
  description: lineTextSchema(500),
  unit: unitSchema,
  quantityThousandths: quantityThousandthsSchema,
  /** `null` means "no price yet". Leave it out to use the price list. */
  unitPriceCents: centsSchema.nullable().optional(),
  /** Why the assistant proposed the line. Never shown to the customer. */
  reason: lineTextSchema(300).nullable().optional(),
  /** Set until someone confirms a proposed quantity. */
  quantityCheck: quantityCheckSchema.nullable().optional(),
  /** The customer decides whether to add it. */
  optional: z.boolean().optional(),
});
export type DraftLine = z.infer<typeof draftLineSchema>;

export const draftInputSchema = z.strictObject({
  customerId: z.uuid(),
  /** The language the customer reads it in. Leave it out to keep the one it has. */
  locale: localeSchema.optional(),
  title: lineTextSchema(200),
  /** Shown to the customer. */
  notes: longTextSchema(5_000),
  /** Never shown to the customer. */
  privateNotes: longTextSchema(5_000),
  validityDays: validityDaysSchema,
  lines: z.array(draftLineSchema).max(MAX_QUOTE_LINES).refine(hasUniqueIds, "Line ids must be unique."),
  discount: adjustmentSchema.nullable(),
  taxes: taxesSchema,
  deposit: adjustmentSchema.nullable(),
});
export type DraftInput = z.infer<typeof draftInputSchema>;
