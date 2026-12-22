import { z } from "zod";

/** Control characters except tab and line breaks. PostgreSQL cannot store NUL at all. */
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const LINE_BREAK_OR_TAB = /[\t\n\r]/;
/** Half of a surrogate pair: not a character, and not valid UTF-8. */
const LONE_SURROGATE = /\p{Surrogate}/u;
const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;

function isStorable(value: string): boolean {
  return !CONTROL.test(value) && !LONE_SURROGATE.test(value);
}

const UNREADABLE = "Remove the unreadable characters.";

/** One line of visible text, such as a name. */
export function lineTextSchema(maxLength: number) {
  return z
    .string()
    .normalize("NFC")
    .trim()
    .max(maxLength)
    .refine((value) => VISIBLE.test(value), "Enter some text.")
    .refine((value) => isStorable(value) && !LINE_BREAK_OR_TAB.test(value), UNREADABLE);
}

/** Text that may be empty and may have several lines, such as notes. */
export function longTextSchema(maxLength: number) {
  return z.string().normalize("NFC").trim().max(maxLength).refine(isStorable, UNREADABLE);
}

/** Lowercase, single spaces. Two names with the same key are the same name. */
export function nameKey(text: string): string {
  return text.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

/** Like `nameKey` but without accents, so "instalacion" finds "Instalación". */
export function searchKey(text: string): string {
  return nameKey(text).normalize("NFD").replace(/\p{Mn}/gu, "");
}
