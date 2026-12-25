import { NUMBER_WORDS } from "./number-words.ts";

// Without the period that ends the sentence.
const AMOUNT = String.raw`\d(?:[\d.,]*\d)?`;
const CODES = "usd|cad|mxn|eur|gbp|aud|nzd|ars|cop|dop|gtq|pen";
const CURRENCY = String.raw`dollars?|bucks?|cents?|euros?|d[oó]lar(?:es)?|pesos?|centavos?|${CODES}|soles|quetzal(?:es)?|quid`;
const NOT_MONEY = String.raw`(?![\d.,]*\s*(?:x\b|%|hours?|hrs?|horas?|ft|feet|foot|pies?|sq|square|m2|metros?|days?|d[ií]as?))`;

const PATTERNS: readonly RegExp[] = [
  new RegExp(String.raw`(?:(?:US|MX|CA|C|AU|A|NZ|RD)?[$€£]|\bS\/\.?)\s*${AMOUNT}(?:\s*(?:k|mil)\b)?`, "giu"),
  new RegExp(String.raw`\b(?:${CODES})\s*${AMOUNT}`, "giu"),
  new RegExp(String.raw`${AMOUNT}\s*(?:k\s*)?(?:[$€£]|(?:${CURRENCY})\b)`, "giu"),
  new RegExp(String.raw`\b${NUMBER_WORDS}\s+(?:${CURRENCY})\b`, "giu"),
];
/** "price is 50", "budget of 5000", "cobra a 45": the word says that the number is money. */
const AFTER_A_WORD = new RegExp(
  String.raw`\b((?:pric(?:e|es|ed|ing)|costs?|charged?|budget|precios?|presupuesto|cuestan?|costos?|cobr\p{L}*|tarifas?)(?:\s+(?:is|are|at|to|of|about|around|es|son|en|a|de|unos?|todos?))*\s*[:=]?\s*)${AMOUNT}${NOT_MONEY}`,
  "giu",
);

export const HIDDEN_AMOUNT = "[amount]";

/**
 * Hides amounts of money. A model never needs them: prices come from the
 * price list, and what it cannot see it cannot copy into a quote.
 */
export function hideMoney(text: string): string {
  const hidden = PATTERNS.reduce((result, pattern) => result.replace(pattern, HIDDEN_AMOUNT), text);
  return hidden.replace(AFTER_A_WORD, `$1${HIDDEN_AMOUNT}`);
}

export function mentionsMoney(text: string): boolean {
  return hideMoney(text) !== text || text.includes(HIDDEN_AMOUNT);
}
