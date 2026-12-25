import { parseQuantityText, searchKey } from "@ai-quotes/domain";
import { digitsForWords } from "./number-words.ts";

/** What follows a number, when it says what the number measures. */
export type NumberTag =
  | "foot" | "square_foot" | "meter" | "square_meter" | "inch" | "hour"
  /** One end of "3 or 4": nobody has said how many yet. */
  | "range"
  /** Something that is never a quantity of work: `2nd`, `10%`, `3 days`. */
  | "other"
  /** Nothing that tells: `12` in `12 doors`. */
  | "none";

export interface StatedNumber {
  readonly thousandths: number;
  readonly tag: NumberTag;
}

/** Lowercase, no accents, fractions and number words as digits. */
export function plainText(text: string): string {
  const fractions = text
    // Compatibility forms turn "1½" into "11⁄2" unless they are apart.
    .replace(/(\d)([¼-¾⅐-⅞])/gu, "$1 $2")
    .replace(/[′’‘]/gu, "'")
    .replace(/[″“”]/gu, '"')
    .replace(/×/gu, " x ");
  return digitsForWords(searchKey(fractions).replaceAll("⁄", "/"));
}

const NUMBER = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?`;
/**
 * What goes before, then whole and fraction, fraction, or plain number; not in the
 * middle of a word such as `r2d2`, except in `12x15`.
 */
const QUANTITY = new RegExp(String.raw`(^|[^\p{L}\d.,]|x)(?:(?:(\d+)[ -]+)?(\d+)/(\d+)|(${NUMBER}))`, "gu");

const TAGS: readonly (readonly [NumberTag, RegExp])[] = [
  ["other", /^(?:st|nd|rd|th)\b|^ ?(?:%|percent|por ciento|o'?clock|am\b|pm\b)|^[- ]?(?:days?|weeks?|months?|years?|dias?|semanas?|mes(?:es)?|anos?|minutes?|minutos?|coats?|manos?|capas?|stor(?:y|ies)|gallons?|galones|lbs?|pounds?|libras?|watts?|volts?|amps?)\b/u],
  ["square_foot", /^[- ]?(?:sq\.? ?(?:ft|feet|foot)|square[- ](?:ft|feet|foot)|sqft|sf|ft2|pies? cuadrados?|pies? ?2|p2)(?![\p{L}\d])/u],
  ["square_meter", /^[- ]?(?:sq\.? ?(?:m|meters?|metres?)|square[- ](?:meters?|metres?)|sqm|m2|mts2|metros? cuadrados?)(?![\p{L}\d])/u],
  ["foot", /^ ?'|^[- ]?(?:(?:linear|lineal|running)[- ])?(?:ft|feet|foot|lf|pies?)(?![\p{L}\d])/u],
  ["inch", /^ ?"|^[- ]?(?:inch|inches|pulgadas?|in(?! (?:the|a|an|my|his|her|their|our|each|every|all|both|this|that|total)\b))(?![\p{L}\d])/u],
  ["meter", /^[- ]?(?:(?:linear|lineal)[- ])?(?:m|mts?|meters?|metres?|metros?)(?![\p{L}\d])/u],
  ["hour", /^[- ]?(?:of |de )?(?:h|hrs?|hours?|horas?)(?![\p{L}\d])/u],
];
const BETWEEN_SIDES = /^(?: (?:wide|long|de (?:ancho|largo|fondo)))? ?(?:x|by|por) ?(?=\d)/u;
/** What joins the two ends of "3 or 4 doors" or "200-250 sq ft". */
const RANGE = /^ ?(?:-|–|or|to|o|a|u) ?$/u;
const RANGE_IN_WORDS = /\b(?:between|entre) $/u;
/** "Bathroom 2", "unit 14" and "May 5" count nothing. */
const NAMED_WITH_NUMBER = /(?:\b(?:unit|apt|apartment|suite|room|bathroom|bedroom|floor|level|building|phase|lot|number|unidad|apto|depto|cuarto|bano|recamara|piso|nivel|edificio|fase|lote|numero|january|february|march|april|may|june|july|august|september|october|november|december)|#) ?$/u;
const AND_A_HALF = /^ ?(?:\p{L}+ )?(?:and a half|y medi[ao])\b/u;
/** `12' 6"` or `12 ft 6 in` is one length. */
const FEET_AND_INCHES = /(?:^|[^\d.,])(\d+) ?(?:'|ft|feet|foot|pies?) ?(?:y )?(\d{1,2}) ?(?:"|in\b|inch(?:es)?\b|pulgadas?\b)/gu;

function tagAfter(rest: string): NumberTag {
  // "Two and a half hours".
  const unit = rest.replace(/^ (?:and a half|y medi[ao])\b/u, "");
  return TAGS.find(([, pattern]) => pattern.test(unit))?.[0] ?? "none";
}

/** Every number in the text, with what it measures. Expects the result of `plainText`. */
export function statedNumbers(plain: string): StatedNumber[] {
  const found: (StatedNumber & { readonly side: boolean })[] = [];
  let previousEnd = 0;
  let isBetween = false;
  for (const match of plain.matchAll(QUANTITY)) {
    const [whole, lead = "", units, top, bottom, number] = match;
    if (lead === "x" && !/\d$/u.test(plain.slice(0, match.index))) continue;
    const start = match.index + lead.length;
    const end = match.index + whole.length;
    const joint = plain.slice(previousEnd, start).replace(/^[- ]?(?:sq\.? ?)?(?:ft|feet|pies|m2?|hours?|horas?|hrs?)\b/u, "");
    const closesRange = previousEnd > 0 && (RANGE.test(joint) || (isBetween && /^ (?:and|y) $/u.test(joint)));
    previousEnd = end;
    isBetween = RANGE_IN_WORDS.test(plain.slice(0, start));
    const first = found.at(-1);
    if (closesRange && first !== undefined) found[found.length - 1] = { ...first, tag: "range", side: false };
    const thousandths =
      number === undefined
        ? Math.round((Number(units ?? 0) + Number(top) / Number(bottom)) * 1_000)
        : parseQuantityText(number);
    if (thousandths === null || !Number.isSafeInteger(thousandths)) continue;
    const rest = plain.slice(end);
    const read = closesRange ? "range" : tagAfter(rest);
    const isSide = read === "none" && (BETWEEN_SIDES.test(rest) || /\d ?(?:x|by|por) ?$/u.test(plain.slice(0, start)));
    const tag = read === "none" && !isSide && NAMED_WITH_NUMBER.test(plain.slice(0, start)) ? "other" : read;
    const half = AND_A_HALF.test(rest) ? 500 : 0;
    found.push({ thousandths: thousandths + half, tag, side: read === "none" && BETWEEN_SIDES.test(rest) });
  }
  for (const [, feet, inches] of plain.matchAll(FEET_AND_INCHES)) {
    found.push({ thousandths: Number(feet) * 1_000 + Math.round((Number(inches) * 1_000) / 12), tag: "foot", side: false });
  }
  // In "12 x 15 ft" both sides are in feet.
  return found.map(({ thousandths, tag, side }, index) => {
    let next = index;
    while (side && found[next]?.side === true) next += 1;
    const last = found[next]?.tag;
    return { thousandths, tag: side && last !== undefined && last !== "other" ? last : tag };
  });
}

/** How a length is said, in either system. */
export const LENGTH_UNIT = String.raw`(?:ft|feet|foot|pies?|m|mts?|met(?:er|re|ro)s?|')`;
const SIDE = String.raw`(\d+(?: \d+/\d+|[.,]\d+)?)`;
/** "12 ft wide by 15 long", "4 metros de ancho por 5". */
const WHICH_SIDE = String.raw`(?: (?:wide|long|de (?:ancho|largo|fondo)))?`;
const SIDES = new RegExp(String.raw`${SIDE} ?${LENGTH_UNIT}?${WHICH_SIDE} ?(?:x|by|por) ?${SIDE}(?: ?(?:${LENGTH_UNIT}?${WHICH_SIDE}(?: ?(?:x|by|por) ?(\d+(?:[.,]\d+)?))?))`, "gu");

/** Every "12 x 15" or "12 x 15 x 8" in the text. Expects the result of `plainText`. */
export function statedSides(plain: string): RegExpMatchArray[] {
  return [...plain.matchAll(SIDES)];
}

/** Whether the text gives more than one size, so that no single one stands for all the work. */
export function hasSeveralSizes(plain: string): boolean {
  return new Set(statedSides(plain).map(([, length, width]) => `${length ?? ""}x${width ?? ""}`)).size > 1;
}
