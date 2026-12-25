import type { Locale } from "@ai-quotes/domain";
import {
  ACTION_WORDS, ASKS_FOR_QUOTE, FILLER, FLOORING, MADE_OF_THEM, NEGATION, NOT_WORK, OBJECT_WORDS, ONLY_IN_SPANISH, ordersInside, REMARK, THING_WORDS, withOneWord,
} from "./demo-words.ts";
import { hasSeveralSizes, LENGTH_UNIT, plainText, statedNumbers, statedSides } from "./measures-in-text.ts";

export type Names = ReadonlySet<string>;

/** What a piece of the notes, or an item of the price list, is about. */
export interface Ideas {
  readonly actions: Names;
  readonly things: Names;
  /** Words with content that the demo does not know. */
  readonly unknown: readonly string[];
}

/** They say which one, a small one or the one outside. Alone they name nothing. */
const WHICH = new Set(["exterior", "interior", "small", "large", "base", "upper", "glass", "shower"]);
/** The things that can be asked for, without what only says which. */
export const nounsOf = (things: Names): string[] => [...things].filter((thing) => !WHICH.has(thing));
export const namesSomething = (things: Names): boolean => nounsOf(things).length > 0;

/** Where tile goes when nobody says that it is for the floor. */
const TILED = ["floor", "shower", "backsplash", "wall", "countertop", "bathtub"];

export function ideasOf(plain: string, locale: Locale): Ideas {
  const actions = new Set<string>();
  const things = new Set<string>();
  const unknown: string[] = [];
  let isNew = false;
  for (const word of withOneWord(plain).match(/\p{L}{2,}/gu) ?? []) {
    const action = locale === "en" && ONLY_IN_SPANISH.has(word) ? undefined : ACTION_WORDS.get(word);
    const thing = THING_WORDS.get(word);
    if (/^(?:new|nuev[oa]s?|wants?|quier[eo]n?)$/u.test(word)) isNew = true;
    else if (action !== undefined) actions.add(action);
    if (thing !== undefined) things.add(thing);
    if (action === undefined && thing === undefined && word.length > 3 && !FILLER.has(word)) unknown.push(word);
  }
  // "New" and "wants" ask to install when nothing else is asked: not in "paint the new door".
  if (isNew && actions.size === 0) actions.add("install");
  // Stripping the old paint is not painting.
  if (actions.has("remove") && actions.delete("paint") && things.size === 0) actions.add("other");
  // "Tile" and "wall" also say which cabinets or floor; a real wall is not a cabinet.
  if (things.has("cabinet") && things.delete("wall")) things.add("upper");
  // Tile that is laid, and ceramic without a place, is a floor.
  if (/\b(?:lay(?:ing)?|laid|ceramicas?|porcelanato)\b/u.test(plain) && things.has("tile") && !TILED.some((place) => things.has(place))) things.add("floor");
  const isMadeOfThem = [...things].some((thing) => MADE_OF_THEM.has(thing));
  if ([...things].some((thing) => FLOORING.has(thing))) {
    if (isMadeOfThem) FLOORING.forEach((material) => things.delete(material));
    else things.add("floor");
  }
  return { actions, things, unknown };
}

const CEILINGS = String.raw`(?:techos?|ceilings?)`;
const HEIGHT = new RegExp(
  String.raw`(?:(?:${CEILINGS}|paredes|walls?)(?: (?:de|a|are|is))? )?(\d+(?:[.,]\d+)?) ?(?:-? ?${LENGTH_UNIT} ?)(?:de (?:alto|altura)|high|tall|(?:high )?ceilings?)(?!\p{L})` +
  String.raw`|${CEILINGS}(?: (?:de|a|are|is|at|es|son|miden?|tienen?))+ (\d+(?:[.,]\d+)?) ?${LENGTH_UNIT}(?!\p{L})`, "u",
);
/** "8 foot walls". Only plural: "a 10 foot wall" may be ten feet long. The word also says what to paint, so it is not in HEIGHT. */
const WALL_HEIGHT = new RegExp(
  String.raw`(\d+(?:[.,]\d+)?) ?-?${LENGTH_UNIT} walls\b|\b(?:paredes|walls)(?: (?:de|a|are|at|son|miden|tienen))+ (\d+(?:[.,]\d+)?) ?${LENGTH_UNIT}(?![\p{L}\d]| (?:cuadrados?|de largo|long|wide))`, "u",
);
const SEVERAL_ROOMS = /(\d+) (?:\p{L}+ )?(?:bedrooms|rooms|bathrooms|offices|cuartos|habitaciones|recamaras|dormitorios|banos|oficinas)\b/u;

export interface Room {
  readonly length: number;
  readonly width: number;
  readonly height: number | null;
  readonly count: number | null;
  readonly unit: "sq_ft" | "sq_m";
}

export const withoutHeight = (plain: string): string => plain.replace(HEIGHT, " ");
export function readHeight(plain: string): number | null {
  const high = HEIGHT.exec(plain) ?? WALL_HEIGHT.exec(plain);
  const height = high?.[1] ?? high?.[2];
  return height === undefined ? null : toNumber(height);
}

/** `10 1/2` is 10.5. */
function toNumber(text: string): number {
  const [whole = "", fraction] = text.replace(",", ".").split(" ");
  const [top, bottom] = (fraction ?? "").split("/").map(Number);
  return Number(whole) + (top !== undefined && bottom ? top / bottom : 0);
}

export function readRoom(plain: string): Room | null {
  const [sides] = statedSides(plain);
  if (sides === undefined) return null;
  const several = SEVERAL_ROOMS.exec(plain);
  return {
    length: toNumber(sides[1] ?? ""),
    width: toNumber(sides[2] ?? ""),
    height: readHeight(plain) ?? (sides[3] === undefined ? null : toNumber(sides[3])),
    count: several === null ? null : Number(several[1]),
    unit: statedNumbers(sides[0]).some(({ tag }) => tag === "meter") ? "sq_m" : "sq_ft",
  };
}

/** One piece of the notes that may ask for work. */
export interface Clause {
  /** Where it is in the notes. */
  readonly start: number;
  readonly end: number;
  readonly plain: string;
  readonly ideas: Ideas;
  /** Whether it says what to do before what to do it to: "paint the walls", not "the walls need paint". */
  readonly startsWithAction: boolean;
  /** Whether it speaks of something said before: "paint them", "cambiarla". */
  readonly speaksOfBefore: boolean;
  /** Which of them, when it names nothing itself: "one large", "2 interiores". */
  readonly which: string | null;
  /** Whether it only says how something is. */
  readonly isRemark: boolean;
  /** Whether it only gives a size: "paint two rooms, 10x12 and 11x14", "and in the hall 4x12". */
  readonly isSize: boolean;
  /** Whether it says how much of each thing there is, or how many in each place: "900 sq ft of ceiling", "2 in the hall". */
  readonly isShare: boolean;
}

/** How much of what was just said: ", 150 sq ft", ", 12 x 15", ", 2 loads". Not ", 150 sq ft of walls", which says of what. */
const HOW_MUCH = String.raw`\s*(?:(?:about|around|unos|como)\s+)?\d[\d.,]*\s*(?:` +
  String.raw`(?:x|by|por)\s*\d|(?:sq|square|linear|lf|ft|feet|foot|pies|hours?|horas?|m2?|metros|meters)\b(?!(?:\s+(?:ft|feet|foot|m|meters?|cuadrados|lineales))?\s+(?:of|de)\s)` +
  String.raw`|(?:loads?|pieces?|units?|of (?:them|these)|(?:in )?total|viajes?|cargas?|piezas?|unidades|en total)\b)`;
/** Between two pieces of work, but not inside "1,200", "two and a half" or "the ceiling, 150 sq ft". */
const BETWEEN_WORK = new RegExp(
  String.raw`,(?!\d{3}\b)(?!${HOW_MUCH})|\s+(?:and|y|e|then|luego|plus)\s+(?!(?:a half|medi[ao])\b)|[.;:!?](?!\d)`, "giu",
);
/** "Between the kitchen" and the hall is one place. */
const HALF_OF_PLACE = /\b(?:between|entre)\s+[\p{L}\d.,]+(?:\s+\p{L}+)?$/iu;

/** "One large in the hall", "10 feet of uppers": nothing else is named. */
const ONE_OF_THEM = /^(?:(?:the|other|another|more|about|el|la|los|las|otr[oa]s?|unos) )*(?:\d+ )?(?:(?:linear )?(?:ft|feet|pies)(?: lineales)? (?:of |de )?)?(?:more |other |mas )?(\p{L}+)(?: ones?| 1)?(?= (?:in|on|at|for|en|del?|para)\b|$)/u;

const SHARE = /^(?:(?:about|around|unos|como) )?\d[\d.,]* (?:(?:in|on|for|en|para) |(?:(?:sq|square|linear) )?(?:ft|feet|foot|pies|m2|metros|meters)(?: (?:cuadrados|lineales))? (?:of|de) )/u;

function readClause(job: string, start: number, end: number, locale: Locale): Clause {
  const plain = plainText(job.slice(start, end));
  const ideas = ideasOf(withoutHeight(plain), locale);
  const spoken = withOneWord(plain).match(/\p{L}{2,}/gu) ?? [];
  const which = THING_WORDS.get(ONE_OF_THEM.exec(plain)?.[1] ?? "") ?? "";
  const first = (known: ReadonlyMap<string, string>) => {
    const at = spoken.findIndex((word) => known.has(word));
    return at === -1 ? Infinity : at;
  };
  return {
    start, end, plain, ideas,
    startsWithAction: first(ACTION_WORDS) < first(THING_WORDS),
    // "Put it in the hall" installs nothing.
    speaksOfBefore: !/\bput (?:it|them|those)\b/u.test(plain) && (/\b(?:it|them|those|these|both)\b/u.test(plain) || spoken.some((word, index) =>
      OBJECT_WORDS.has(word) || (/^l[oa]s?$/u.test(word) && ACTION_WORDS.has(spoken[index + 1] ?? "")))),
    which: WHICH.has(which) ? which : null,
    isRemark: ideas.actions.size === 0 && REMARK.test(withoutHeight(plain)),
    isSize: ideas.actions.size === 0 && !namesSomething(ideas.things) && ideas.unknown.length === 0 && statedSides(plain).length === 1,
    isShare: SHARE.test(plain),
  };
}

/** The pieces of work in a sentence, as places in the notes. */
function* piecesOf(job: string, from: number, to: number): Generator<readonly [start: number, end: number]> {
  let start = from;
  const cuts = [...job.slice(from, to).matchAll(BETWEEN_WORK)].filter((cut) => !(/^\s/u.test(cut[0]) && HALF_OF_PLACE.test(job.slice(from, from + cut.index))));
  for (const cut of [...cuts, null]) {
    const end = cut === null ? to : from + cut.index;
    // Dictation has no commas.
    const spoken = [...job.slice(start, end).matchAll(/\S+/gu)];
    for (const index of ordersInside(spoken.map(([word]) => plainText(word).replace(/[^\p{L}\d]/gu, "")))) {
      const next = start + (spoken[index]?.index ?? 0);
      yield [start, next];
      spoken.forEach((word) => { word.index -= next - start; });
      start = next;
    }
    yield [start, end];
    start = cut === null ? to : end + cut[0].length;
  }
}

export interface Sentence {
  readonly plain: string;
  readonly clauses: readonly Clause[];
}

/** The sentences of the notes, and the separate pieces of work in each one. */
export function readNotes(job: string, locale: Locale): Sentence[] {
  const sentences: Sentence[] = [];
  let from = 0;
  for (const mark of [...job.matchAll(/([.;:!?])\s+|\n+/gu), null]) {
    const to = mark === null ? job.length : mark.index + (mark[1]?.length ?? 0);
    const clauses: Clause[] = [];
    for (const [start, end] of piecesOf(job, from, to)) {
      const piece = job.slice(start, end);
      const [lead = ""] = /^[\s\-•*¿¡(]*/u.exec(piece) ?? [];
      const last = start + piece.trimEnd().length;
      if (start + lead.length < last) clauses.push(readClause(job, start + lead.length, last, locale));
    }
    sentences.push({ plain: plainText(job.slice(from, to)), clauses: clauses.filter(({ plain }) => !NOT_WORK.test(plain.replace(ASKS_FOR_QUOTE, "")) && !NEGATION.test(plain)) });
    from = mark === null ? to : mark.index + mark[0].length;
  }
  return sentences;
}

/** "Paint the walls. The room is 12x14.": the only size of the notes, in a sentence that asks for nothing. */
export function roomOfAll(sentences: readonly Sentence[], locale: Locale): Room | null {
  const sized = sentences.map(({ plain }) => plain).filter((plain) => hasSeveralSizes(plain) || statedSides(plain).length > 0);
  const [only = ""] = sized;
  const { actions, things } = ideasOf(withoutHeight(only), locale);
  return sized.length === 1 && !hasSeveralSizes(only) && actions.size === 0 && !namesSomething(things) ? readRoom(only) : null;
}
