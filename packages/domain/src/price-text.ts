import { currencySymbol, type Currency } from "./currency.ts";

/** `1234`, `1,234` or `1234.50`: a point for decimals. */
const POINT_DECIMAL = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/;
/** `12,50` or `1.234,50`: a comma for decimals, which must be present. */
const COMMA_DECIMAL = /^(\d+|\d{1,3}(?:\.\d{3})+),(\d{1,2})$/;

/** Takes away `$`, `CAD` or `CA$` for Canadian dollars. */
function withoutCurrency(text: string, currency: Currency): string {
  const symbol = currencySymbol(currency);
  // The longest first. `S/. 50` is how soles were written until 2015; without the space it could be fifty cents.
  const marks = [`${symbol}. `, `${currency.slice(0, 2)}$`, symbol, currency];
  const amount = text.trim();
  for (const mark of marks) {
    if (amount.toUpperCase().startsWith(mark)) return amount.slice(mark.length).trimStart();
    if (amount.toUpperCase().endsWith(mark)) return amount.slice(0, -mark.length).trimEnd();
  }
  return amount;
}

/**
 * Reads a price written by a person and returns cents, or `null` when the
 * text is not clearly one amount.
 *
 * It never guesses: `1.234` could be one dollar or a thousand, `9.999` has a
 * fraction of a cent, and `€20` is not a price in dollars, so all are refused.
 */
export function parsePriceText(text: string, currency: Currency): number | null {
  const amount = withoutCurrency(text, currency);
  const match = POINT_DECIMAL.exec(amount) ?? COMMA_DECIMAL.exec(amount);
  if (match === null) return null;
  const units = (match[1] ?? "").replace(/[.,]/g, "");
  const cents = Number(`${units}${(match[2] ?? "").padEnd(2, "0")}`);
  return Number.isSafeInteger(cents) ? cents : null;
}
