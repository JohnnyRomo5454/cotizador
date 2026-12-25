import { calculateQuote, type QuoteTotals } from "./pricing.ts";
import { isIncluded, type Adjustment, type Tax, type Unit } from "./quote-input.ts";
import type { Currency } from "./currency.ts";
import type { Locale } from "./records.ts";

/** What the customer may see of a quote. It has no field for costs, margin or private notes. */
export interface CustomerDocument {
  /** The language it is written in. */
  readonly locale: Locale;
  readonly currency: Currency;
  readonly companyName: string;
  readonly customerName: string;
  readonly customerAddress: string;
  readonly number: number;
  readonly version: number;
  readonly title: string;
  readonly notes: string;
  /** Calendar date in the company's time zone, or `null` before it is sent. */
  readonly sentOn: string | null;
  /** Last day it can be accepted, or `null` before it is sent. */
  readonly validUntil: string | null;
  readonly validityDays: number;
  readonly lines: readonly {
    readonly id: string;
    readonly description: string;
    readonly unit: Unit;
    readonly quantityThousandths: number;
    readonly unitPriceCents: number | null;
    readonly totalCents: number | null;
    /** The customer decides whether to add it. */
    readonly optional: boolean;
    /** Whether it counts in the totals. */
    readonly included: boolean;
  }[];
  readonly totals: Omit<QuoteTotals, "lines" | "issues">;
}

export interface CustomerDocumentSource {
  readonly locale: Locale;
  readonly currency: Currency;
  readonly companyName: string;
  readonly customerName: string;
  readonly customerAddress: string;
  readonly number: number;
  readonly version: number;
  readonly title: string;
  readonly notes: string;
  readonly sentOn: string | null;
  readonly validUntil: string | null;
  readonly validityDays: number;
  readonly lines: readonly {
    readonly id: string;
    readonly description: string;
    readonly unit: Unit;
    readonly quantityThousandths: number;
    readonly unitPriceCents: number | null;
    readonly optional?: boolean | undefined;
  }[];
  readonly discount: Adjustment | null;
  readonly taxes: readonly Tax[];
  readonly deposit: Adjustment | null;
}

/** An id that is not one of the optional lines of the quote. */
export class UnknownOptionError extends Error {
  readonly code = "unknown_option";
  constructor() {
    super("That is not an optional item of this quote.");
    this.name = "UnknownOptionError";
  }
}

/**
 * Builds the customer's view by naming each field it keeps, so a new internal
 * field never reaches the customer by accident.
 *
 * @throws {UnknownOptionError} when something that is not an optional line was chosen.
 */
export function customerDocument(
  source: CustomerDocumentSource,
  chosenLineIds: readonly string[] = [],
): CustomerDocument {
  for (const id of chosenLineIds) {
    if (source.lines.find((line) => line.id === id)?.optional !== true) throw new UnknownOptionError();
  }
  const input = {
    lines: source.lines.map((line) => ({
      id: line.id,
      description: line.description,
      unit: line.unit,
      quantityThousandths: line.quantityThousandths,
      unitPriceCents: line.unitPriceCents,
      unitCostCents: null,
      optional: line.optional ?? false,
    })),
    discount: source.discount,
    taxes: [...source.taxes],
    deposit: source.deposit,
  };
  const { lines: lineTotals, issues: _issues, ...totals } = calculateQuote(input, chosenLineIds);
  return {
    locale: source.locale,
    currency: source.currency,
    companyName: source.companyName,
    customerName: source.customerName,
    customerAddress: source.customerAddress,
    number: source.number,
    version: source.version,
    title: source.title,
    notes: source.notes,
    sentOn: source.sentOn,
    validUntil: source.validUntil,
    validityDays: source.validityDays,
    lines: source.lines.map((line, index) => ({
      id: line.id,
      description: line.description,
      unit: line.unit,
      quantityThousandths: line.quantityThousandths,
      unitPriceCents: line.unitPriceCents,
      totalCents: lineTotals[index]?.totalCents ?? null,
      optional: line.optional ?? false,
      included: isIncluded(line, chosenLineIds),
    })),
    totals,
  };
}
