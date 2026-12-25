import { currencyName, type Currency } from "./currency.ts";
import { formatQuantity } from "./number-text.ts";
import type { Unit } from "./quote-input.ts";
import type { Locale } from "./records.ts";

/**
 * The words of the customer's document. The screen, the PDF and the emails all
 * read them from here, so they cannot disagree.
 */
interface DocumentText {
  readonly quote: string;
  readonly version: (version: number) => string;
  readonly preparedFor: string;
  readonly item: string;
  readonly quantity: string;
  readonly price: string;
  readonly amount: string;
  readonly priceToConfirm: string;
  readonly optionalItems: string;
  readonly optionalNote: string;
  readonly added: string;
  readonly notAdded: string;
  readonly subtotal: string;
  readonly discount: string;
  readonly total: string;
  readonly deposit: string;
  readonly amountsIn: (currency: string) => string;
  readonly notes: string;
  readonly sentOn: (date: string) => string;
  readonly validUntil: (date: string) => string;
  readonly validFor: (days: number) => string;
  readonly logo: (company: string) => string;
  readonly acceptedTitle: string;
  readonly acceptedBy: (name: string) => string;
  readonly acceptedDrawn: string;
  readonly fingerprint: string;
  readonly recordNote: string;
  readonly page: (page: number, pages: number) => string;
  readonly units: Readonly<Record<Unit, string>>;
  /** After any quantity but one. */
  readonly unitsMany: Readonly<Record<Unit, string>>;
  readonly months: readonly string[];
}

export const DOCUMENT_TEXT: Readonly<Record<Locale, DocumentText>> = {
  en: {
    quote: "Quote",
    version: (version) => `Version ${String(version)}`,
    preparedFor: "Prepared for",
    item: "Item",
    quantity: "Quantity",
    price: "Price",
    amount: "Amount",
    priceToConfirm: "To be confirmed",
    optionalItems: "Optional items",
    optionalNote: "Not part of the total unless they are added.",
    added: "Added",
    notAdded: "Not added",
    subtotal: "Subtotal",
    discount: "Discount",
    total: "Total",
    deposit: "Deposit to start",
    amountsIn: (currency) => `Amounts in ${currency}.`,
    notes: "Notes",
    sentOn: (date) => `Sent on ${date}`,
    validUntil: (date) => `Valid until ${date}`,
    validFor: (days) => `Valid for ${String(days)} days after it is sent`,
    logo: (company) => `${company} logo`,
    acceptedTitle: "Accepted",
    acceptedBy: (name) => `Accepted by ${name}`,
    acceptedDrawn: "Accepted with this drawn name",
    fingerprint: "Fingerprint of this version (SHA-256)",
    recordNote: "This is a record of the acceptance, not a certified signature.",
    page: (page, pages) => `Page ${String(page)} of ${String(pages)}`,
    units: { hour: "hour", each: "each", sq_ft: "sq ft", sq_m: "m²", linear_ft: "linear ft", lump_sum: "whole job" },
    unitsMany: { hour: "hours", each: "each", sq_ft: "sq ft", sq_m: "m²", linear_ft: "linear ft", lump_sum: "whole jobs" },
    months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  },
  es: {
    quote: "Cotización",
    version: (version) => `Versión ${String(version)}`,
    preparedFor: "Preparada para",
    item: "Trabajo",
    quantity: "Cantidad",
    price: "Precio",
    amount: "Monto",
    priceToConfirm: "Por confirmar",
    optionalItems: "Opcionales",
    optionalNote: "Solo suman al total si las agregas.",
    added: "Agregada",
    notAdded: "No agregada",
    subtotal: "Subtotal",
    discount: "Descuento",
    total: "Total",
    deposit: "Anticipo para empezar",
    amountsIn: (currency) => `Montos en ${currency}.`,
    notes: "Notas",
    sentOn: (date) => `Enviada el ${date}`,
    validUntil: (date) => `Válida hasta el ${date}`,
    validFor: (days) => `Válida por ${String(days)} días desde que se envía`,
    logo: (company) => `Logo de ${company}`,
    acceptedTitle: "Aceptada",
    acceptedBy: (name) => `Aceptada por ${name}`,
    acceptedDrawn: "Aceptada con esta firma",
    fingerprint: "Huella de esta versión (SHA-256)",
    recordNote: "Esto es un registro de la aceptación, no una firma certificada.",
    page: (page, pages) => `Página ${String(page)} de ${String(pages)}`,
    units: { hour: "hora", each: "unidad", sq_ft: "pie²", sq_m: "m²", linear_ft: "pie lineal", lump_sum: "trabajo completo" },
    unitsMany: { hour: "horas", each: "unidades", sq_ft: "pies²", sq_m: "m²", linear_ft: "pies lineales", lump_sum: "trabajos completos" },
    months: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
  },
};

/** A quantity with its unit, such as `1 hour` or `22 unidades`. */
export function formatMeasure(thousandths: number, unit: Unit, locale: Locale): string {
  const { units, unitsMany } = DOCUMENT_TEXT[locale];
  return `${formatQuantity(thousandths, locale)} ${(thousandths === 1000 ? units : unitsMany)[unit]}`;
}

/** Says which dollars or pesos they are. US dollars go without it, as people there write them. */
export function currencyNote(currency: Currency, locale: Locale): string | null {
  return currency === "USD" ? null : DOCUMENT_TEXT[locale].amountsIn(currencyName(currency, locale));
}

/**
 * A calendar date such as `2026-03-31`, written out. Written by hand because
 * `Intl` changes its wording between versions, and a document must not.
 */
export function formatCalendarDate(date: string, locale: Locale): string {
  const [year = "", month = "", day = ""] = date.split("-");
  const name = DOCUMENT_TEXT[locale].months[Number(month) - 1] ?? "";
  return locale === "es" ? `${String(Number(day))} ${name} ${year}` : `${name} ${String(Number(day))}, ${year}`;
}

/** Date, time and zone, such as `Mar 31, 2026, 2:05 PM (America/Chicago)`. */
export function formatInstant(instant: Date, timeZone: string, locale: Locale): string {
  const parts = new Map(
    new Intl.DateTimeFormat("en-US", {
      calendar: "gregory",
      numberingSystem: "latn",
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(instant)
      .map(({ type, value }) => [type, value]),
  );
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.get(type) ?? "";
  const date = formatCalendarDate(`${part("year")}-${part("month")}-${part("day")}`, locale);
  const hour = Number(part("hour"));
  const time =
    locale === "es"
      ? `${part("hour")}:${part("minute")}`
      : `${String(hour % 12 === 0 ? 12 : hour % 12)}:${part("minute")} ${hour < 12 ? "AM" : "PM"}`;
  return `${date}, ${time} (${timeZone.replaceAll("_", " ")})`;
}
