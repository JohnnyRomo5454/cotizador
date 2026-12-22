import type { Locale } from "@ai-quotes/domain";
import { en, type Dictionary } from "./en.ts";
import { es } from "./es.ts";

export type { Dictionary };
export const dictionaries: Readonly<Record<Locale, Dictionary>> = { en, es };

export function errorText(t: Dictionary, code: string): string {
  return (t.errors as Readonly<Record<string, string>>)[code] ?? t.errors.unknown;
}

/** A calendar date such as `2026-03-31`, written out. */
export function formatDate(date: string, locale: Locale): string {
  const options = { dateStyle: "medium", timeZone: "UTC" } as const;
  return new Intl.DateTimeFormat(locale === "es" ? "es-US" : "en-US", options).format(
    new Date(`${date}T00:00:00Z`),
  );
}

export function formatDateTime(instant: string, locale: Locale): string {
  const options = { dateStyle: "medium", timeStyle: "short" } as const;
  return new Intl.DateTimeFormat(locale === "es" ? "es-US" : "en-US", options).format(new Date(instant));
}
