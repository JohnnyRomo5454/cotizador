import {
  calculateMargin,
  calculateQuote,
  centsToText,
  draftInputSchema,
  lineTextSchema,
  parsePercentText,
  parsePriceText,
  parseQuantityText,
  localeSchema,
  quantityCheckSchema,
  percentToText,
  quantityToText,
  unitSchema,
  type Adjustment,
  type Currency,
  type DraftInput,
  type Locale,
  type QuoteInput,
  type QuoteMargin,
  type QuoteTotals,
} from "@ai-quotes/domain";
import { z } from "zod";
import type { QuoteView } from "../api.ts";

/**
 * The editor keeps what is in each field, so half-typed text survives a reload.
 * Numbers are read from it only to save and to show totals.
 */
const lineFormSchema = z.object({
  id: z.string(),
  priceItemId: z.string().nullable(),
  description: z.string(),
  unit: unitSchema,
  quantity: z.string(),
  /** Empty means "no price yet". */
  price: z.string(),
  /** From the price list, for the owner's margin. Never sent back. */
  costCents: z.number().nullable(),
  /** Why the assistant proposed it. Older text kept on a device has neither of these. */
  reason: z.string().nullable().default(null),
  quantityCheck: quantityCheckSchema.nullable().default(null),
  optional: z.boolean().default(false),
});
export type LineForm = z.infer<typeof lineFormSchema>;

const adjustmentFormSchema = z.object({ kind: z.enum(["none", "rate", "fixed"]), value: z.string() });
export type AdjustmentForm = z.infer<typeof adjustmentFormSchema>;

const taxFormSchema = z.object({ id: z.string(), name: z.string(), rate: z.string() });
export type TaxForm = z.infer<typeof taxFormSchema>;

export const quoteFormSchema = z.object({
  customerId: z.string(),
  /** Missing in text kept by an earlier version of the app; then the quote keeps its own. */
  locale: localeSchema.optional(),
  title: z.string(),
  notes: z.string(),
  privateNotes: z.string(),
  validityDays: z.string(),
  lines: z.array(lineFormSchema),
  discount: adjustmentFormSchema,
  deposit: adjustmentFormSchema,
  taxes: z.array(taxFormSchema),
});
export type QuoteForm = z.infer<typeof quoteFormSchema>;

export function adjustmentForm(adjustment: Adjustment | null): AdjustmentForm {
  if (adjustment === null) return { kind: "none", value: "" };
  return adjustment.kind === "rate"
    ? { kind: "rate", value: percentToText(adjustment.ratePpm) }
    : { kind: "fixed", value: centsToText(adjustment.amountCents) };
}

export function formFromQuote(quote: QuoteView): QuoteForm {
  return {
    customerId: quote.customerId,
    locale: quote.locale,
    title: quote.title,
    notes: quote.notes,
    privateNotes: quote.privateNotes,
    validityDays: String(quote.validityDays),
    lines: quote.lines.map((line) => ({
      id: line.id,
      priceItemId: line.priceItemId,
      description: line.description,
      unit: line.unit,
      quantity: quantityToText(line.quantityThousandths),
      price: line.unitPriceCents === null ? "" : centsToText(line.unitPriceCents),
      costCents: line.unitCostCents ?? null,
      reason: line.reason,
      quantityCheck: line.quantityCheck,
      optional: line.optional,
    })),
    discount: adjustmentForm(quote.discount),
    deposit: adjustmentForm(quote.deposit),
    taxes: quote.taxes.map((tax) => ({ id: tax.id, name: tax.name, rate: percentToText(tax.ratePpm) })),
  };
}

export type FieldError = "required" | "quantity" | "price" | "percent" | "days" | "text";
/** Keys such as `title` or `line.<id>.quantity`. */
export type FieldErrors = Readonly<Record<string, FieldError>>;

/** `undefined` when the text cannot be read. */
export function readAdjustment(form: AdjustmentForm, currency: Currency): Adjustment | null | undefined {
  if (form.kind === "none") return null;
  if (form.kind === "rate") {
    const ratePpm = parsePercentText(form.value);
    return ratePpm === null ? undefined : { kind: "rate", ratePpm };
  }
  const amountCents = parsePriceText(form.value, currency);
  return amountCents === null ? undefined : { kind: "fixed", amountCents };
}

export interface ReadForm {
  /** Ready to save, or `null` while a field is wrong. */
  readonly draft: DraftInput | null;
  readonly errors: FieldErrors;
}

export function readForm(form: QuoteForm, currency: Currency): ReadForm {
  const errors: Record<string, FieldError> = {};
  const lines = form.lines.map((line) => {
    const quantityThousandths = parseQuantityText(line.quantity);
    if (quantityThousandths === null) errors[`line.${line.id}.quantity`] = "quantity";
    const unitPriceCents = line.price.trim() === "" ? null : parsePriceText(line.price, currency);
    if (line.price.trim() !== "" && unitPriceCents === null) errors[`line.${line.id}.price`] = "price";
    return {
      id: line.id,
      priceItemId: line.priceItemId,
      description: line.description,
      unit: line.unit,
      quantityThousandths: quantityThousandths ?? 0,
      unitPriceCents,
      reason: line.reason,
      quantityCheck: line.quantityCheck,
      optional: line.optional,
    };
  });
  const discount = readAdjustment(form.discount, currency);
  if (discount === undefined) errors["discount"] = form.discount.kind === "rate" ? "percent" : "price";
  const deposit = readAdjustment(form.deposit, currency);
  if (deposit === undefined) errors["deposit"] = form.deposit.kind === "rate" ? "percent" : "price";
  const taxes = form.taxes.map((tax) => {
    const ratePpm = parsePercentText(tax.rate);
    if (ratePpm === null) errors[`tax.${tax.id}.rate`] = "percent";
    return { id: tax.id, name: tax.name, ratePpm: ratePpm ?? 0 };
  });
  const validityDays = /^\d{1,3}$/.test(form.validityDays.trim()) ? Number(form.validityDays) : 0;

  const result = draftInputSchema.safeParse({
    customerId: form.customerId,
    locale: form.locale,
    title: form.title,
    notes: form.notes,
    privateNotes: form.privateNotes,
    validityDays,
    lines,
    discount: discount ?? null,
    taxes,
    deposit: deposit ?? null,
  });
  for (const issue of result.error?.issues ?? []) {
    const [root, index, leaf] = issue.path;
    let key = String(root);
    if (root === "lines" && typeof index === "number") key = `line.${form.lines[index]?.id ?? ""}.${String(leaf)}`;
    if (root === "taxes" && typeof index === "number") key = `tax.${form.taxes[index]?.id ?? ""}.${String(leaf)}`;
    if (key.endsWith(".quantityThousandths") || key.endsWith(".unitPriceCents") || key.endsWith(".ratePpm")) continue;
    const empty = (leaf === undefined ? form[root as "title"] : "").trim() === "";
    if (root === "validityDays") errors[key] = "days";
    else if (root === "title") errors[key] = empty ? "required" : "text";
    else if (key.endsWith(".description")) {
      errors[key] = form.lines[index as number]?.description.trim() === "" ? "required" : "text";
    } else if (key.endsWith(".name")) {
      errors[key] = form.taxes[index as number]?.name.trim() === "" ? "required" : "text";
    } else errors[key] = "text";
  }
  const valid = result.success && Object.keys(errors).length === 0;
  return { draft: valid ? result.data : null, errors };
}

const nameSchema = lineTextSchema(500);
/** A name that is still empty must not stop a sum. */
const nameOr = (text: string) => nameSchema.safeParse(text).data ?? "-";

/**
 * What can be calculated and shown right now. Lines with an unreadable quantity
 * are left out, and unreadable prices count as missing.
 */
export function readableContent(form: QuoteForm, currency: Currency): QuoteInput {
  const lines = form.lines.flatMap((line) => {
    const quantityThousandths = parseQuantityText(line.quantity);
    if (quantityThousandths === null) return [];
    return [
      {
        id: line.id,
        description: nameOr(line.description),
        unit: line.unit,
        quantityThousandths,
        unitPriceCents: line.price.trim() === "" ? null : parsePriceText(line.price, currency),
        unitCostCents: line.costCents,
        quantityCheck: line.quantityCheck,
        optional: line.optional,
      },
    ];
  });
  const taxes = form.taxes.flatMap((tax) => {
    const ratePpm = parsePercentText(tax.rate);
    return ratePpm === null ? [] : [{ id: tax.id, name: nameOr(tax.name), ratePpm }];
  });
  return {
    lines,
    discount: readAdjustment(form.discount, currency) ?? null,
    taxes,
    deposit: readAdjustment(form.deposit, currency) ?? null,
  };
}

/** The rest are counted, so the list never looks complete when it is not. */
export const MAX_SHOWN_ISSUES = 5;

export interface LiveTotals {
  readonly totals: QuoteTotals;
  readonly margin: QuoteMargin | null;
}

/** The same calculation the server does. `null` when the amounts are too large. */
export function liveTotals(form: QuoteForm, currency: Currency): LiveTotals | null {
  const input = readableContent(form, currency);
  try {
    const totals = calculateQuote(input);
    // A line that was left out would make the margin look better than it is.
    const complete = input.lines.length === form.lines.length;
    return { totals, margin: complete ? calculateMargin(input) : null };
  } catch {
    return null;
  }
}

export interface CompanyForm {
  readonly name: string;
  readonly locale: Locale;
  readonly currency: Currency;
  readonly timeZone: string;
  readonly validityDays: string;
  readonly deposit: AdjustmentForm;
  readonly taxes: TaxForm[];
}

/** The numbers of the company settings, with the same rules as a quote's. */
export function readCompanyNumbers(form: CompanyForm) {
  const { name, locale, currency, timeZone } = form;
  const errors: Record<string, FieldError> = {};
  const validityDays = /^\d{1,3}$/.test(form.validityDays.trim()) ? Number(form.validityDays) : 0;
  if (validityDays < 1 || validityDays > 365) errors["validityDays"] = "days";
  const deposit = readAdjustment(form.deposit, currency);
  if (deposit === undefined) errors["deposit"] = form.deposit.kind === "rate" ? "percent" : "price";
  const taxes = form.taxes.map((tax) => {
    const ratePpm = parsePercentText(tax.rate);
    if (ratePpm === null) errors[`tax.${tax.id}.rate`] = "percent";
    if (tax.name.trim() === "") errors[`tax.${tax.id}.name`] = "required";
    return { id: tax.id, name: tax.name, ratePpm: ratePpm ?? 0 };
  });
  return { input: { name, locale, currency, timeZone, validityDays, taxes, deposit: deposit ?? null }, errors };
}
