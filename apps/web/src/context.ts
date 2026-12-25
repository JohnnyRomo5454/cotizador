import type { User } from "@ai-quotes/db";
import { formatMoney, type Currency, type Locale } from "@ai-quotes/domain";
import { createContext, useContext } from "react";
import type { Api } from "./api.ts";
import type { Dictionary } from "./i18n/index.ts";
import type { Theme } from "./preferences.ts";

export interface AppState {
  readonly api: Api;
  readonly user: User;
  readonly t: Dictionary;
  readonly locale: Locale;
  /** What the company quotes in. */
  readonly currency: Currency;
  readonly theme: Theme;
  readonly setLocale: (locale: Locale) => void;
  readonly setCurrency: (currency: Currency) => void;
  readonly setTheme: (theme: Theme) => void;
  readonly signOut: () => void;
  /** `null` where people come in without a password, as in the demo. */
  readonly changePassword: ((current: string, next: string) => Promise<void>) | null;
  /** Sample data that anyone may enter. */
  readonly demo: boolean;
  /** The demo runs inside this browser, so links only work here. */
  readonly local: boolean;
}

/** The words of the screen. The customer's page has them without the rest of the app. */
export const TextContext = createContext<{ readonly t: Dictionary; readonly locale: Locale } | null>(null);

export function useTexts() {
  const texts = useContext(TextContext);
  if (texts === null) throw new Error("useTexts needs the text context.");
  return texts;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const state = useContext(AppContext);
  if (state === null) throw new Error("useApp needs the app context.");
  return state;
}

/** Writes amounts of the company, such as `$1,234.50`. */
export function useMoney(): (cents: number) => string {
  const { locale, currency } = useApp();
  return (cents) => formatMoney(cents, locale, currency);
}
