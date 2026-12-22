/** `1234`, `1,234` or `1234.50`: a point for decimals. */
const POINT_DECIMAL = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/;
/** `12,50` or `1.234,50`: a comma for decimals, which must be present. */
const COMMA_DECIMAL = /^(\d+|\d{1,3}(?:\.\d{3})+),(\d{1,2})$/;

/**
 * Reads a price written by a person and returns cents, or `null` when the
 * text is not clearly one amount.
 *
 * It never guesses: `1.234` could be one dollar or a thousand, and `9.999`
 * has a fraction of a cent, so both are refused instead of rounded.
 */
export function parsePriceText(text: string): number | null {
  const amount = text.trim().replace(/^\$\s*/, "");
  const match = POINT_DECIMAL.exec(amount) ?? COMMA_DECIMAL.exec(amount);
  if (match === null) return null;
  const units = (match[1] ?? "").replace(/[.,]/g, "");
  const cents = Number(`${units}${(match[2] ?? "").padEnd(2, "0")}`);
  return Number.isSafeInteger(cents) ? cents : null;
}
