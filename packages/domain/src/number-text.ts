import { currencySymbol, type Currency } from "./currency.ts";

/**
 * Reads what a person types for quantities and rates.
 *
 * Like prices, these are never guessed: text that is not clearly one number
 * returns `null` and the interface asks again.
 */

/** `1234`, `1,234` or `1.125`: a point for decimals. */
const POINT_QUANTITY = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,3}))?$/;
/** `1,5` or `12,25`: a comma for decimals. Three digits after a comma mean thousands. */
const COMMA_QUANTITY = /^(\d+),(\d{1,2})$/;
const PERCENT = /^(\d{1,3})(?:[.,](\d{1,4}))?$/;

function scaled(units: string, fraction: string, places: number): number | null {
  const value = Number(`${units.replaceAll(",", "")}${fraction.padEnd(places, "0")}`);
  return Number.isSafeInteger(value) ? value : null;
}

/** Thousandths of a unit, so `1.5` is 1500. */
export function parseQuantityText(text: string): number | null {
  const trimmed = text.trim();
  const match = POINT_QUANTITY.exec(trimmed) ?? COMMA_QUANTITY.exec(trimmed);
  if (match === null) return null;
  return scaled(match[1] ?? "", match[2] ?? "", 3);
}

/** Parts per million, so `8.875` (percent) is 88750. From 0 to 100 %. */
export function parsePercentText(text: string): number | null {
  const match = PERCENT.exec(text.trim().replace(/\s*%$/, ""));
  if (match === null) return null;
  const ppm = scaled(match[1] ?? "", match[2] ?? "", 4);
  return ppm !== null && ppm <= 1_000_000 ? ppm : null;
}

/** An integer with `places` implied decimals, written with a point: (1250, 2) is `12.50`. */
function decimalText(value: number, places: number): `${number}` {
  const sign = value < 0 ? "-" : "";
  const digits = String(Math.abs(value)).padStart(places + 1, "0");
  return `${sign}${digits.slice(0, -places)}.${digits.slice(-places)}` as `${number}`;
}

function trimZeros(text: string): string {
  return text.replace(/\.?0+$/, "");
}

/** Text for a price field: no symbol and no thousands separator. */
export function centsToText(cents: number): string {
  return decimalText(cents, 2);
}

export function quantityToText(thousandths: number): string {
  return trimZeros(decimalText(thousandths, 3));
}

export function percentToText(ppm: number): string {
  return trimZeros(decimalText(ppm, 4));
}

/** United States conventions in both languages: `1,234.50`. */
const INTL_LOCALE = { en: "en-US", es: "es-US" } as const;
type FormatLocale = keyof typeof INTL_LOCALE;

// The exact decimal text goes to `Intl`, so no amount passes through a float.
export function formatMoney(cents: number, locale: FormatLocale, currency: Currency): string {
  const amount = new Intl.NumberFormat(INTL_LOCALE[locale], {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(decimalText(Math.abs(cents), 2));
  return `${cents < 0 ? "-" : ""}${currencySymbol(currency)}${amount}`;
}

/** Small costs, in millionths of a dollar, such as one use of the assistant. */
export function formatMicros(micros: number, locale: FormatLocale): string {
  return new Intl.NumberFormat(INTL_LOCALE[locale], {
    style: "currency", currency: "USD", maximumFractionDigits: 4,
  }).format(decimalText(micros, 6));
}

export function formatQuantity(thousandths: number, locale: FormatLocale): string {
  return new Intl.NumberFormat(INTL_LOCALE[locale], { maximumFractionDigits: 3 }).format(
    decimalText(thousandths, 3),
  );
}

/** Rates are shown in full; a figure such as a margin reads better with `digits` of 1. */
export function formatPercent(ppm: number, locale: FormatLocale, digits = 4): string {
  return new Intl.NumberFormat(INTL_LOCALE[locale], {
    style: "percent",
    maximumFractionDigits: digits,
  }).format(decimalText(ppm, 6));
}
