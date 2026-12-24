import { localeSchema, type Locale } from "@ai-quotes/domain";
import { z } from "zod";

export const themeSchema = z.enum(["system", "light", "dark"]);
export type Theme = z.infer<typeof themeSchema>;

/** Reads stored JSON, treating anything unexpected as absent. */
export function readStored<T extends z.ZodType>(key: string, schema: T): z.infer<T> | null {
  try {
    const result = schema.safeParse(JSON.parse(localStorage.getItem(key) ?? "null"));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** A browser that refuses to store keeps working, just without remembering. */
export function writeStored(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Nothing to do: the value lives on in memory for this visit.
  }
}

const LOCALE_KEY = "ai-quotes.locale";
const THEME_KEY = "ai-quotes.theme";

/** A link that ends in `#es` or `#en` opens the demo in that language, once: what is chosen later wins. */
function localeOfLink(): Locale | null {
  const result = localeSchema.safeParse(location.hash.slice(1));
  if (!result.success) return null;
  writeStored(LOCALE_KEY, result.data);
  history.replaceState(null, "", location.pathname + location.search);
  return result.data;
}

export function initialLocale(): Locale {
  return localeOfLink() ?? readStored(LOCALE_KEY, localeSchema) ?? (navigator.language.startsWith("es") ? "es" : "en");
}

export function initialTheme(): Theme {
  return readStored(THEME_KEY, themeSchema) ?? "system";
}

export function applyPreferences(locale: Locale, theme: Theme): void {
  document.documentElement.lang = locale;
  if (theme === "system") delete document.documentElement.dataset["theme"];
  else document.documentElement.dataset["theme"] = theme;
  writeStored(LOCALE_KEY, locale);
  writeStored(THEME_KEY, theme);
}
