import { calculateQuote, type QuoteTotals } from "./pricing.ts";
import type { Adjustment, Tax, Unit } from "./quote-input.ts";

/** What the customer may see of a quote. It has no field for costs, margin or private notes. */
export interface CustomerDocument {
  readonly companyName: string;
  readonly customerName: string;
  readonly customerAddress: string;
  readonly number: number;
  readonly version: number;
  readonly title: string;
  readonly notes: string;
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
  }[];
  readonly totals: Omit<QuoteTotals, "lines" | "issues">;
}

export interface CustomerDocumentSource {
  readonly companyName: string;
  readonly customerName: string;
  readonly customerAddress: string;
  readonly number: number;
  readonly version: number;
  readonly title: string;
  readonly notes: string;
  readonly validUntil: string | null;
  readonly validityDays: number;
  readonly lines: readonly {
    readonly id: string;
    readonly description: string;
    readonly unit: Unit;
    readonly quantityThousandths: number;
    readonly unitPriceCents: number | null;
  }[];
  readonly discount: Adjustment | null;
  readonly taxes: readonly Tax[];
  readonly deposit: Adjustment | null;
}

/**
 * Builds the customer's view by naming each field it keeps, so a new internal
 * field never reaches the customer by accident.
 */
export function customerDocument(source: CustomerDocumentSource): CustomerDocument {
  const { lines: lineTotals, issues: _issues, ...totals } = calculateQuote({
    lines: source.lines.map((line) => ({
      id: line.id,
      description: line.description,
      unit: line.unit,
      quantityThousandths: line.quantityThousandths,
      unitPriceCents: line.unitPriceCents,
      unitCostCents: null,
    })),
    discount: source.discount,
    taxes: [...source.taxes],
    deposit: source.deposit,
  });
  return {
    companyName: source.companyName,
    customerName: source.customerName,
    customerAddress: source.customerAddress,
    number: source.number,
    version: source.version,
    title: source.title,
    notes: source.notes,
    validUntil: source.validUntil,
    validityDays: source.validityDays,
    lines: source.lines.map((line, index) => ({
      id: line.id,
      description: line.description,
      unit: line.unit,
      quantityThousandths: line.quantityThousandths,
      unitPriceCents: line.unitPriceCents,
      totalCents: lineTotals[index]?.totalCents ?? null,
    })),
    totals,
  };
}
