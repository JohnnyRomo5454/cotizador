import type { Locale, Unit } from "@ai-quotes/domain";
import { ACTION_WORDS, ANOTHER, FILLER, NEGATION, NOT_WORK, THING_WORDS, UNKNOWN_ORDER, withTakenAway } from "./demo-words.ts";
import { hasSeveralSizes, plainText, statedNumbers, statedSides, type NumberTag } from "./measures-in-text.ts";
import type { CatalogEntry, DraftModel, DraftRequest, RawLine, RawProposal } from "./model.ts";

/** What a clause or a price list item is about. */
interface Ideas {
  readonly actions: ReadonlySet<string>;
  readonly things: ReadonlySet<string>;
  /** Words with content that the demo does not know. */
  readonly unknown: readonly string[];
}

const HEIGHT = /(?:(?:techos?|ceilings?|paredes|walls?)(?: (?:de|a|are|is))? )?(\d+(?:[.,]\d+)?) ?(?:-? ?(?:ft|feet|foot|pies?|m|metros?|') ?)(?:de (?:alto|altura)|high|tall|(?:high )?ceilings?)\b|(?:techos?|ceilings?)(?: (?:de|a|are|is|at))+ (\d+(?:[.,]\d+)?) ?(?:ft|feet|foot|pies?|m|metros?|')/u;
/** "8 foot walls". Only plural: "a 10 foot wall" may be ten feet long. The word also says what to paint, so it is not in HEIGHT. */
const WALL_HEIGHT = /(\d+(?:[.,]\d+)?) ?-?(?:ft|feet|foot|pies?|m|metros?|') walls\b|\b(?:paredes|walls)(?: (?:de|a|are|at))+ (\d+(?:[.,]\d+)?) ?(?:ft|feet|foot|pies?|m|metros?|')(?![\p{L}\d]| (?:cuadrados?|de largo|long|wide))/u;
const SEVERAL_ROOMS = /(\d+) (?:\p{L}+ )?(?:bedrooms|rooms|bathrooms|offices|cuartos|habitaciones|recamaras|banos|oficinas)\b/u;

/** Where tile goes when nobody says that it is for the floor. */
const TILED = ["floor", "shower", "backsplash", "wall", "countertop", "bathtub"];

function ideasOf(plain: string): Ideas {
  const actions = new Set<string>();
  const things = new Set<string>();
  const unknown: string[] = [];
  for (const word of withTakenAway(plain).match(/\p{L}{2,}/gu) ?? []) {
    const action = ACTION_WORDS.get(word);
    const thing = THING_WORDS.get(word);
    if (action !== undefined) actions.add(action);
    if (thing !== undefined) things.add(thing);
    if (action === undefined && thing === undefined && word.length > 3 && !FILLER.has(word)) unknown.push(word);
  }
  // "Tile" and "wall" also say which cabinets or floor; a real wall is not a cabinet.
  if (things.has("cabinet") && things.delete("wall")) things.add("upper");
  // Tile that is laid, and ceramic without a place, is a floor.
  if (/\b(?:lay(?:ing)?|ceramica?)\b/u.test(plain) && things.has("tile") && !TILED.some((place) => things.has(place))) things.add("floor");
  return { actions, things, unknown };
}

/** Replacing something usually means installing the new one. */
const COMPATIBLE: Readonly<Record<string, readonly string[]>> = { replace: ["install"], install: ["replace", "build", "frame"] };

function agrees(item: ReadonlySet<string>, said: ReadonlySet<string>): boolean {
  if (item.size === 0) return true;
  const wanted = said.size === 0 ? ["install"] : [...said];
  return wanted.some((action) => item.has(action) || (COMPATIBLE[action] ?? []).some((other) => item.has(other)));
}

/** These say which kind it is, so leaving one out matters more. */
const DECISIVE = new Set(["exterior", "interior", "recessed", "small", "large", "base", "upper", "shower"]);

function score(item: Ideas, said: Ideas): number {
  if (!agrees(item.actions, said.actions)) return 0;
  let result = 0;
  let shared = 0;
  for (const thing of item.things) {
    if (said.things.has(thing)) {
      shared += 1;
      result += DECISIVE.has(thing) ? 1.5 : 2;
    } else result -= 1;
  }
  for (const thing of said.things) if (!item.things.has(thing)) result -= DECISIVE.has(thing) ? 1.5 : 0.75;
  if (shared === 0) return 0;
  return result + ([...item.actions].some((action) => said.actions.has(action)) ? 1 : 0);
}

const TEXTS = {
  en: {
    asked: (words: string) => `You wrote: “${words}”.`,
    size: (item: string) => `What are the measures for “${item}”?`,
    height: "How high are the walls?",
    count: (item: string) => `How many are there for “${item}”?`,
    which: (options: string) => `Which one do you mean: ${options}?`,
    unlisted: (words: string) => `“${words}” is not in your price list. What do you charge for it?`,
  },
  es: {
    asked: (words: string) => `Escribiste: «${words}».`,
    size: (item: string) => `¿Qué medidas tiene «${item}»?`,
    height: "¿Qué altura tienen las paredes?",
    count: (item: string) => `¿Cuántas unidades son de «${item}»?`,
    which: (options: string) => `¿A cuál te refieres: ${options}?`,
    unlisted: (words: string) => `«${words}» no está en tu lista de precios. ¿Cuánto cobras?`,
  },
} satisfies Record<Locale, unknown>;

interface Room {
  readonly length: number;
  readonly width: number;
  readonly height: number | null;
  readonly count: number | null;
  readonly unit: "sq_ft" | "sq_m";
}

/** `10 1/2` is 10.5. */
function toNumber(text: string): number {
  const [whole = "", fraction] = text.replace(",", ".").split(" ");
  const [top, bottom] = (fraction ?? "").split("/").map(Number);
  return Number(whole) + (top !== undefined && bottom ? top / bottom : 0);
}

function readRoom(plain: string): Room | null {
  const [sides] = statedSides(plain);
  if (sides === undefined) return null;
  const high = HEIGHT.exec(plain) ?? WALL_HEIGHT.exec(plain);
  const height = high?.[1] ?? high?.[2] ?? sides[3];
  const several = SEVERAL_ROOMS.exec(plain);
  return {
    length: toNumber(sides[1] ?? ""),
    width: toNumber(sides[2] ?? ""),
    height: height === undefined ? null : toNumber(height),
    count: several === null ? null : Number(several[1]),
    unit: statedNumbers(sides[0]).some(({ tag }) => tag === "meter") ? "sq_m" : "sq_ft",
  };
}

/** Between two pieces of work, but not inside "1,200", "between 3 and 4", "two and a half" or "the ceiling, 150 sq ft". */
const BETWEEN_WORK =
  /,(?!\d{3}\b)(?!\s*(?:(?:about|around|unos|como)\s+)?\d[\d.,]*\s*(?:(?:x|by|por)\s*\d|(?:sq|square|linear|lf|ft|feet|pies|hours?|horas?|m2|metros)\b))|(?<!\b(?:between|entre)\s+\d[\d.,]*)\s+(?:and|y|e|then|luego|plus)\s+(?!(?:a half|medi[ao])\b)|[.;:!?](?!\d)/iu;

/** Sentences, then the separate pieces of work in each one. */
function splitWork(job: string): { readonly sentence: string; readonly clauses: readonly string[] }[] {
  return job.split(/(?<=[.;:!?])\s+|\n+/u).map((sentence) => ({
    sentence,
    clauses: sentence
      .split(BETWEEN_WORK)
      .map((clause) => clause.replace(/^[\s\-•*]+|\s+$/gu, ""))
      .filter((clause) => clause !== ""),
  }));
}

/** "Paint the walls. The room is 12x14.": the only size of the text, in a sentence that asks for nothing. */
function roomOfAll(sentences: readonly string[]): Room | null {
  const sized = sentences.filter((sentence) => hasSeveralSizes(sentence) || statedSides(sentence).length > 0);
  const [only = ""] = sized;
  const { actions, things } = ideasOf(only.replace(HEIGHT, " "));
  return sized.length === 1 && !hasSeveralSizes(only) && actions.size === 0 && things.size === 0 ? readRoom(only) : null;
}

const NO_MEASURE = { measure: "not_stated", amount: null, length: null, width: null, height: null, count: null } as const;
type Measured = Pick<RawLine, "unit" | "measure" | "amount" | "length" | "width" | "height" | "count">;

const TAG_OF: Readonly<Partial<Record<Unit, NumberTag>>> = {
  hour: "hour", sq_ft: "square_foot", sq_m: "square_meter", linear_ft: "foot", each: "none",
};

/** The floor of the room says nothing about how much tile goes in the shower. */
const ROOM_FLOOR = new Set(["floor", "vinyl", "laminate", "hardwood", "carpet", "subfloor", "ceiling"]);
const NOT_THE_ROOM = new Set(["shower", "backsplash", "countertop", "deck", "exterior", "cabinet"]);

function coversRoom(item: Ideas): boolean {
  const things = [...item.things];
  return !things.some((thing) => NOT_THE_ROOM.has(thing)) && (item.things.has("wall") || things.some((thing) => ROOM_FLOOR.has(thing)));
}

function measureFor(item: Ideas, unit: Unit, plain: string, room: Room | null): Measured {
  if (unit === "lump_sum") return { ...NO_MEASURE, unit, measure: "amount", amount: 1 };
  const isSide = statedSides(plain).length > 0;
  const numbers = statedNumbers(plain);
  const stated = numbers.find(({ tag }) => tag === TAG_OF[unit] && !(isSide && unit !== "hour"));
  if (stated !== undefined) return { ...NO_MEASURE, unit, measure: "amount", amount: stated.thousandths / 1_000 };
  if (unit === "each") {
    // "The doors" may be any number of them.
    const several = /\b(?:all|todos|todas|\p{L}{3,}(?:doors|windows|lights|outlets|cabinets)|doors|windows|lights|outlets|cabinets|holes|puertas|ventanas|luces|enchufes|gabinetes|agujeros)\b/u.test(plain);
    return several || numbers.some(({ tag }) => tag === "range") ? { ...NO_MEASURE, unit } : { ...NO_MEASURE, unit, measure: "amount", amount: 1 };
  }
  if (unit === "hour" || room === null) return { ...NO_MEASURE, unit };
  const sides = { ...NO_MEASURE, length: room.length, width: room.width, count: room.count };
  if (unit === "linear_ft") {
    const isAround = item.things.has("baseboard") || item.things.has("crown") || item.things.has("trim");
    return isAround && room.unit === "sq_ft" ? { ...sides, unit, measure: "perimeter" } : { ...NO_MEASURE, unit };
  }
  // Measures said for the room are not those of whatever else is done in it.
  if (!isSide && !coversRoom(item)) return { ...NO_MEASURE, unit };
  if (item.things.has("wall")) return { ...sides, unit: room.unit, measure: "walls", height: room.height };
  return { ...sides, unit: room.unit, measure: "area" };
}

function propose({ job, locale, catalog }: DraftRequest): RawProposal {
  const t = TEXTS[locale];
  const entries = catalog.map((entry) => ({ entry, ideas: ideasOf(plainText(`${entry.name} ${entry.description}`)) }));
  const lines: RawLine[] = [];
  const questions: string[] = [];
  const add = (clause: string, entry: CatalogEntry | null, measured: Measured) => {
    const words = clause.slice(0, 200);
    lines.push({ item: entry?.ref ?? null, description: entry?.name ?? clause, ...measured, evidence: clause, reason: t.asked(words) });
  };

  const work = splitWork(job);
  let room = roomOfAll(work.map(({ sentence }) => plainText(sentence)));
  let area: number | null = null;
  for (const { sentence, clauses } of work) {
    const all = plainText(sentence);
    // "Bedroom 12x15 and office 10x10, carpet in both": the demo does not add rooms up, it asks.
    room = hasSeveralSizes(all) ? null : (readRoom(all) ?? room);
    let actions: ReadonlySet<string> = new Set();
    let before: Ideas["things"] = new Set();
    for (const clause of clauses) {
      const plain = plainText(clause);
      if (NOT_WORK.test(plain) || NEGATION.test(plain)) continue;
      const heard = ideasOf(plain.replace(HEIGHT, " "));
      const said = heard.things.size === 0 && ANOTHER.test(plain) ? { ...heard, things: before } : heard;
      // "Paint the walls and the ceiling": the second one is painted too.
      if (said.actions.size > 0) actions = said.actions;
      if (said.things.size > 0) before = said.things;
      const [first = ""] = /\p{L}+/u.exec(plain) ?? [];
      if (said.actions.size === 0 && said.unknown.includes(first) && locale === "es" && UNKNOWN_ORDER.test(first)) {
        add(clause, null, { ...NO_MEASURE, unit: "lump_sum", measure: "amount", amount: 1 });
        questions.push(t.unlisted(clause));
        continue;
      }
      const meant = { ...said, actions };
      const ranked = entries
        .map(({ entry, ideas }) => ({ entry, ideas, score: score(ideas, meant) }))
        .filter((each) => each.score >= 1.25)
        .sort((a, b) => b.score - a.score);
      const [best, second] = ranked;
      if (best === undefined) {
        // Only what is clearly asked for: a remark about the customer is not work.
        if (said.actions.size > 0 && (said.unknown.length > 0 || said.things.size > 0)) {
          add(clause, null, { ...NO_MEASURE, unit: "lump_sum", measure: "amount", amount: 1 });
          questions.push(t.unlisted(clause));
        }
        continue;
      }
      const tied = ranked.filter((each) => each.score === best.score);
      if (second !== undefined && tied.length > 1) {
        add(clause, null, { ...NO_MEASURE, unit: best.entry.unit, measure: "amount", amount: 1 });
        questions.push(t.which(tied.slice(0, 3).map(({ entry }) => entry.name).join(" / ")));
        continue;
      }
      // Remarks with no action, such as "the kitchen floor is uneven", are not orders.
      if (actions.size === 0 && best.score < 1.5) continue;
      const own = hasSeveralSizes(plain) ? null : (statedSides(plain).length > 0 ? readRoom(plain) : room);
      const measured = measureFor(best.ideas, best.entry.unit, plain, own);
      const { unit } = best.entry;
      if (measured.measure === "amount" && (unit === "sq_ft" || unit === "sq_m")) area = measured.amount;
      // "Wallpaper gone, 200 sq ft, then paint those walls": the same surface.
      const isSame = measured.measure === "not_stated" && area !== null && /\b(?:those|same|esas|esos|mismas?|mismos?)\b/u.test(plain);
      const final: Measured = isSame ? { ...NO_MEASURE, unit, measure: "amount", amount: area } : measured;
      add(clause, best.entry, final);
      if (final.measure === "not_stated" || final.unit !== unit) questions.push((unit === "each" ? t.count : t.size)(best.entry.name));
      if (final.measure === "walls" && final.height === null) questions.push(t.height);
    }
  }
  return { lines, questions: [...new Set(questions)] };
}

/**
 * A stand-in for a real model, for the demo and the tests: fixed rules and a
 * short vocabulary. The same text always gives the same draft, nothing leaves
 * the machine and nothing is charged. It does not look at photos.
 */
export const demoModel: DraftModel = {
  id: "demo-rules",
  kind: "demo",
  seesPhotos: false,
  maxCostMicros: () => 0,
  propose: (request) =>
    Promise.resolve({ output: propose(request), usage: { inputTokens: 0, outputTokens: 0, costMicros: 0 } }),
};
