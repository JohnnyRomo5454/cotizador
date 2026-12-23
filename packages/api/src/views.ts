import type { PriceItem, Quote } from "@ai-quotes/db";

type WithoutCost<T> = Omit<T, "unitCostCents"> & { unitCostCents?: number | null };

export function withoutCost<T extends { readonly unitCostCents: number | null }>(record: T): WithoutCost<T> {
  const { unitCostCents: _hidden, ...visible } = record;
  return visible;
}

/** Costs are left out, not blanked, so nobody mistakes "hidden" for "unknown". */
export function priceItemView(showCosts: boolean) {
  return (item: PriceItem): WithoutCost<PriceItem> => (showCosts ? item : withoutCost(item));
}

export function quoteView(showCosts: boolean) {
  return (quote: Quote) => {
    if (showCosts) return quote;
    const { margin: _hidden, lines, ...visible } = quote;
    return { ...visible, lines: lines.map(withoutCost) };
  };
}
