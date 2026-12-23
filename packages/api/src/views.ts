import type { Company, PriceItem, Quote } from "@ai-quotes/db";

type WithoutCost<T> = Omit<T, "unitCostCents"> & { unitCostCents?: number | null };

export function withoutCost<T extends { readonly unitCostCents: number | null }>(record: T): WithoutCost<T> {
  const { unitCostCents: _hidden, ...visible } = record;
  return visible;
}

/** Costs are left out, not blanked, so nobody mistakes "hidden" for "unknown". */
export function priceItemView(showCosts: boolean) {
  return (item: PriceItem): WithoutCost<PriceItem> => (showCosts ? item : withoutCost(item));
}

/** Where a file is stored never leaves the server; what kind it is does. */
export function companyView({ logo, ...company }: Company) {
  return { ...company, logoType: logo?.type ?? null };
}

function sentPartiesView(parties: Quote["sentParties"]) {
  if (parties === null) return null;
  const { logo, ...visible } = parties;
  return { ...visible, logoType: logo?.type ?? null };
}

export function quoteView(showCosts: boolean) {
  return (stored: Quote) => {
    const quote = { ...stored, sentParties: sentPartiesView(stored.sentParties) };
    if (showCosts) return quote;
    const { margin: _hidden, lines, ...visible } = quote;
    return { ...visible, lines: lines.map(withoutCost) };
  };
}
