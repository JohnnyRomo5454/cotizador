import { z } from "zod";
import type { Locale } from "./records.ts";

/**
 * What a company can quote in. All of them have two decimals, because amounts
 * are integers in hundredths. The symbols and names are written here because
 * `Intl` changes them between versions, and a document must not.
 */
const CURRENCIES = {
  USD: { symbol: "$", en: "US dollars", es: "dólares estadounidenses" },
  CAD: { symbol: "$", en: "Canadian dollars", es: "dólares canadienses" },
  MXN: { symbol: "$", en: "Mexican pesos", es: "pesos mexicanos" },
  EUR: { symbol: "€", en: "euros", es: "euros" },
  GBP: { symbol: "£", en: "pounds sterling", es: "libras esterlinas" },
  AUD: { symbol: "$", en: "Australian dollars", es: "dólares australianos" },
  NZD: { symbol: "$", en: "New Zealand dollars", es: "dólares neozelandeses" },
  ARS: { symbol: "$", en: "Argentine pesos", es: "pesos argentinos" },
  COP: { symbol: "$", en: "Colombian pesos", es: "pesos colombianos" },
  DOP: { symbol: "RD$", en: "Dominican pesos", es: "pesos dominicanos" },
  GTQ: { symbol: "Q", en: "Guatemalan quetzales", es: "quetzales guatemaltecos" },
  PEN: { symbol: "S/", en: "Peruvian soles", es: "soles peruanos" },
} as const satisfies Readonly<Record<string, Readonly<Record<"symbol" | Locale, string>>>>;

export type Currency = keyof typeof CURRENCIES;
export const currencySchema = z.enum(Object.keys(CURRENCIES) as [Currency, ...Currency[]]);

export function currencySymbol(currency: Currency): string {
  return CURRENCIES[currency].symbol;
}

/** Such as `Canadian dollars (CAD)`. */
export function currencyName(currency: Currency, locale: Locale): string {
  return `${CURRENCIES[currency][locale]} (${currency})`;
}
