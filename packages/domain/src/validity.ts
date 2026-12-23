import { z } from "zod";

const MS_PER_DAY = 86_400_000;

/** A calendar date with no time, such as `2026-03-31`. */
export const calendarDateSchema = z.iso.date();
export const validityDaysSchema = z.int().min(1).max(365);

export function isKnownTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** The date on the wall calendar of a time zone (IANA name) at a given instant. */
export function calendarDateIn(timeZone: string, instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    calendar: "gregory",
    numberingSystem: "latn",
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? "";
  return calendarDateSchema.parse(`${part("year")}-${part("month")}-${part("day")}`);
}

/** Last day on which a quote sent on `sentOn` can be accepted. */
export function lastValidDate(sentOn: string, validityDays: number): string {
  const start = Date.parse(`${calendarDateSchema.parse(sentOn)}T00:00:00Z`);
  const end = new Date(start + validityDaysSchema.parse(validityDays) * MS_PER_DAY);
  return calendarDateSchema.parse(end.toISOString().slice(0, 10));
}

/** How long before the last valid day the customer is reminded. */
export const REMINDER_DAYS = 3;

/** The day to remind the customer, or `null` when the quote is too short-lived for a reminder to help. */
export function reminderDate(sentOn: string, validUntil: string): string | null {
  const end = Date.parse(`${calendarDateSchema.parse(validUntil)}T00:00:00Z`);
  const date = new Date(end - REMINDER_DAYS * MS_PER_DAY).toISOString().slice(0, 10);
  return date > calendarDateSchema.parse(sentOn) ? date : null;
}

/** A quote is valid through the whole of its last day. */
export function isPastValidity(validUntil: string, today: string): boolean {
  // ISO dates sort in calendar order.
  return calendarDateSchema.parse(today) > calendarDateSchema.parse(validUntil);
}
