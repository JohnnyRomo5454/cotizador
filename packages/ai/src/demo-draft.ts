import type { Locale, Unit } from "@ai-quotes/domain";
import { ideasOf, namesSomething, type Ideas, type Names, type Room } from "./demo-reading.ts";
import { isPlural, THING_WORDS, withOneWord } from "./demo-words.ts";
import { plainText, statedNumbers, statedSides, type NumberTag } from "./measures-in-text.ts";
import type { CatalogEntry, DraftRequest, RawLine, RawProposal } from "./model.ts";

/** Whoever replaces or builds something usually installs the new one. */
const COMPATIBLE: Readonly<Record<string, readonly string[]>> = {
  replace: ["install", "build"], install: ["replace", "build", "frame"], build: ["install", "frame"],
};
/** Few items do this, so the action alone says which: "skim coat 200 sq ft". */
const TELLING = new Set(["waterproof", "skim", "texture", "level", "refinish"]);
/** These say which kind it is, so leaving one out matters more. */
const DECISIVE = new Set(["exterior", "interior", "recessed", "small", "large", "base", "upper", "shower", "siding", "stairs"]);
/** Said and not in the item, they make it another one: taking a wood floor out is not taking tile out. */
const OTHER_KIND = new Set([...DECISIVE, "vinyl", "laminate", "hardwood", "tile", "carpet"]);
/** The least that an item has to look like what was said, and what a word on its own needs: "sink", in a list. */
const ENOUGH = 1.25;
const ENOUGH_ALONE = 1.5;

function agrees(item: Names, said: Names): boolean {
  if (item.size === 0) return true;
  const wanted = said.size === 0 ? ["install"] : [...said];
  return wanted.some((action) => item.has(action) || (COMPATIBLE[action] ?? []).some((other) => item.has(other)));
}

const isSameWord = (one: string, other: string) => one === other || `${one}s` === other || one === `${other}s` || `${one}es` === other || one === `${other}es`;

/** For what each company adds to its list, such as "Install skylight": more than half of its words have to be there. */
function scoreByWords({ unknown }: Ideas, said: Ideas): number {
  const shared = unknown.filter((word) => said.unknown.some((other) => isSameWord(word, other))).length;
  return shared * 2 > unknown.length ? 1 + (shared * 2) / unknown.length : 0;
}

function score(item: Ideas, said: Ideas): number {
  if (!agrees(item.actions, said.actions)) return 0;
  if (item.things.size === 0) return scoreByWords(item, said);
  const isTold = [...item.actions].some((action) => said.actions.has(action) && TELLING.has(action));
  if (said.things.size === 0) return isTold ? ENOUGH : 0;
  const shared = new Set([...item.things].filter((thing) => said.things.has(thing)));
  // "The small one" is not just any item with something small.
  if (shared.size === 0 || !(namesSomething(shared) || shared.size === item.things.size || isTold)) return 0;
  let result = said.actions.size === 0 ? 0 : [...item.actions].some((action) => said.actions.has(action)) ? 1 : 0.5;
  for (const thing of item.things) result += shared.has(thing) ? (DECISIVE.has(thing) ? 1.5 : 2) : -1;
  for (const thing of said.things) if (!item.things.has(thing)) result -= OTHER_KIND.has(thing) ? 1.5 : 0.75;
  return result;
}

const TEXTS = {
  en: {
    asked: (words: string) => `You wrote: “${words}”.`,
    size: (item: string) => `What are the measures for “${item}”?`,
    height: "How high are the walls?",
    count: (item: string) => `How many are there for “${item}”?`,
    which: (options: string) => `Which one do you mean: ${options}?`,
    unlisted: (words: string) => `“${words}” is not in your price list. What do you charge for it?`,
    alsoPainted: "Are the ceiling and the trim painted too?",
    oldOne: (words: string) => `Who takes the old one out in “${words}”? That is not in your price list.`,
    remark: (words: string) => `You also wrote: “${words}”. Is there anything to do there?`,
    bathroom: "What goes in the bathroom: demolition, floor, shower, vanity, toilet, paint?",
    kitchen: "What goes in the kitchen: demolition, cabinets, countertop, backsplash, sink, lights?",
  },
  es: {
    asked: (words: string) => `Escribiste: «${words}».`,
    size: (item: string) => `¿Qué medidas tiene «${item}»?`,
    height: "¿Qué altura tienen las paredes?",
    count: (item: string) => `¿Cuántas unidades son de «${item}»?`,
    which: (options: string) => `¿A cuál te refieres: ${options}?`,
    unlisted: (words: string) => `«${words}» no está en tu lista de precios. ¿Cuánto cobras?`,
    alsoPainted: "¿También se pintan el techo y las molduras?",
    oldOne: (words: string) => `¿Quién quita lo viejo en «${words}»? Eso no está en tu lista de precios.`,
    remark: (words: string) => `También escribiste: «${words}». ¿Hay que hacer algo ahí?`,
    bathroom: "¿Qué incluye el baño: demolición, piso, ducha, lavamanos, inodoro, pintura?",
    kitchen: "¿Qué incluye la cocina: demolición, gabinetes, mesón, salpicadero, fregadero, luces?",
  },
} satisfies Record<Locale, unknown>;

const NO_MEASURE = { measure: "not_stated", amount: null, length: null, width: null, height: null, count: null } as const;
const ONE = { ...NO_MEASURE, measure: "amount", amount: 1 } as const;
type Measured = Pick<RawLine, "unit" | "measure" | "amount" | "length" | "width" | "height" | "count">;

/** How a quantity of each unit is said, first in its own system. */
const TAGS_OF: Readonly<Partial<Record<Unit, readonly NumberTag[]>>> = {
  hour: ["hour"], sq_ft: ["square_foot", "square_meter"], sq_m: ["square_meter", "square_foot"], linear_ft: ["foot", "meter"],
};
const UNIT_SAID: Readonly<Partial<Record<NumberTag, Unit>>> = { square_foot: "sq_ft", square_meter: "sq_m" };

/** The floor of the room says nothing about how much tile goes in the shower. */
const NOT_THE_ROOM = new Set(["shower", "backsplash", "countertop", "deck", "exterior", "cabinet"]);
const ROOM_FLOOR = new Set(["floor", "vinyl", "laminate", "hardwood", "carpet", "subfloor", "ceiling"]);
const ON_THE_WALLS = new Set(["wall", "wallpaper"]);
const AROUND_THE_ROOM = new Set(["baseboard", "crown", "trim"]);
export const hasAny = (things: Names, others: Names) => [...things].some((thing) => others.has(thing));

function measureFor({ things }: Ideas, unit: Unit, plain: string, room: Room | null): Measured {
  if (unit === "lump_sum") return { ...ONE, unit };
  if (unit === "each") {
    // "A vanity with two sinks" is one.
    const main = plain.replace(DETAIL, " ");
    const counts = statedNumbers(main);
    const count = counts.find(({ tag }) => tag === "none");
    if (count !== undefined) return { ...ONE, unit, amount: count.thousandths / 1_000 };
    // "The doors" may be any number of them.
    const isSeveral = /\b(?:all|todos|todas)\b/u.test(main) || (withOneWord(main).match(/\p{L}+/gu) ?? []).some((word) => isPlural(word) && things.has(THING_WORDS.get(word) ?? ""));
    return isSeveral || counts.some(({ tag }) => tag === "range") ? { ...NO_MEASURE, unit } : { ...ONE, unit };
  }
  const isSide = statedSides(plain).length > 0;
  const numbers = statedNumbers(plain);
  // "Two electricians for 6 hours" is not six hours.
  if (unit === "hour" && numbers.some(({ tag, thousandths }) => tag === "none" && thousandths > 1_000)) return { ...NO_MEASURE, unit };
  const stated = (TAGS_OF[unit] ?? []).flatMap((wanted) => numbers.filter(({ tag }) => tag === wanted)).at(0);
  if (stated !== undefined && !(isSide && unit !== "hour")) return { ...ONE, unit: UNIT_SAID[stated.tag] ?? unit, amount: stated.thousandths / 1_000 };
  if (unit === "hour" || room === null) return { ...NO_MEASURE, unit };
  const sides = { ...NO_MEASURE, length: room.length, width: room.width, count: room.count };
  if (unit === "linear_ft") return hasAny(things, AROUND_THE_ROOM) ? { ...sides, unit, measure: "perimeter" } : { ...NO_MEASURE, unit };
  const isOnTheWalls = hasAny(things, ON_THE_WALLS);
  // Measures said for the room are not those of whatever else is done in it.
  if (!isSide && (hasAny(things, NOT_THE_ROOM) || !(isOnTheWalls || hasAny(things, ROOM_FLOOR)))) return { ...NO_MEASURE, unit };
  return isOnTheWalls ? { ...sides, unit: room.unit, measure: "walls", height: room.height } : { ...sides, unit: room.unit, measure: "area" };
}

/** What comes after "with" is a detail of the thing: "a vanity with two sinks". */
export const DETAIL = / (?:with|con) [^,]*/u;

/** What is asked for in one place of the notes, once it is known what it speaks of. */
export interface Task {
  readonly said: Ideas;
  readonly start: number;
  readonly end: number;
  /** Where its measures are looked for. */
  readonly plain: string;
  /** What to call it when it is not in the list, if its own words are not clear. */
  readonly name?: string;
  /** Said without a verb, or worked out: anything clearer about the same item takes its place. */
  readonly isGuess?: boolean;
  /** Part of something that was said as a whole: "paint walls and ceilings, 900 sq ft of ceilings". */
  readonly isShare?: boolean;
}

/** Something that was said and asks for nothing by itself. It is not lost: if nothing else answers it, it is a question. */
export interface Remark {
  readonly start: number;
  readonly end: number;
  readonly things: Names;
  /** For "remodel the bathroom": the lines there were. What comes after says what goes in it. */
  readonly linesBefore?: number;
}

/** How people ask for it, which is not part of the work: "could you please", "quiero que me". */
const LEAD =
  /^(?:(?:hi|hello|hey|hola|ok|so|well|bueno|pues|please|por favor|also|tambi[eé]n)[ ,]+)*(?:(?:(?:can|could|would) you(?: please)?|(?:i|we|he|she|they)(?:'d| would)? (?:need|want|like)s?(?: you)?(?: to)?|(?:me |nos |se )?(?:pueden?|podr[ií]an?)|(?:quier(?:o|e|en)|queremos|necesit(?:o|a|an|amos))(?: que)?(?: (?:me|nos|les?|se))?|hay que|me urge|ten(?:go|emos) que) )?/iu;
/** The words of the notes as a line of a quote. */
function asLine(words: string): string {
  const line = words.replace(LEAD, "");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

interface Drafted {
  readonly line: RawLine;
  readonly task: Task;
  /** What is still needed for this line. */
  readonly questions: readonly string[];
  /** The items it could be, when several fit equally well. */
  readonly options?: readonly CatalogEntry[];
}
const SIZES = ["measure", "amount", "length", "width", "height", "count"] as const;

/** The price list, and the lines and questions that come out of it. */
export class Draft {
  /** What is not about one line. */
  private readonly questions: string[] = [];
  private readonly lines: Drafted[] = [];
  /** What was asked for so far, to tell which remarks were left without an answer. */
  private readonly asked = new Set<string>();
  /** The last area that was said: "wallpaper gone, 200 sq ft, then paint those walls". */
  private area: Measured | null = null;
  private readonly t;
  private readonly entries;
  private readonly job: string;

  constructor({ job, locale, catalog }: DraftRequest) {
    this.job = job;
    this.t = TEXTS[locale];
    this.entries = catalog.map((entry) => ({ entry, ideas: ideasOf(plainText(`${entry.name} ${entry.description}`), locale) }));
  }

  /** Whether the list has something like it, said with a verb or on its own. */
  has(said: Ideas): boolean {
    return (this.find(said)[0]?.score ?? 0) >= (said.actions.size > 0 ? ENOUGH : ENOUGH_ALONE);
  }

  /** @returns the same with what was spoken of before, when that says which of several items it is. */
  toldApart(said: Ideas, before: readonly string[]): Ideas {
    const tied = this.find(said);
    if (tied.length < 2) return said;
    const both = { ...said, things: new Set([...before, ...said.things]) };
    const [one, another] = this.find(both);
    return another === undefined && tied.some(({ entry }) => entry === one?.entry) ? both : said;
  }

  /** The items that fit best: more than one when they fit equally well. Nobody buys a bathtub by the square foot. */
  private find(asked: Ideas, isArea = false) {
    // Whoever paints the baseboard paints the trim.
    const isTrim = asked.actions.has("paint") && hasAny(asked.things, AROUND_THE_ROOM);
    const said = isTrim ? { ...asked, things: new Set([...asked.things, "trim"]) } : asked;
    const ranked = this.entries.map((each) => ({ ...each, score: score(each.ideas, said) - (isArea && each.entry.unit === "each" ? 1 : 0) }));
    const best = Math.max(ENOUGH, ...ranked.map((each) => each.score));
    return ranked.filter((each) => each.score === best);
  }

  private add(task: Task, entry: CatalogEntry | null, measured: Measured, questions: readonly string[], options?: readonly CatalogEntry[]): void {
    const evidence = this.job.slice(task.start, task.end);
    const line = { item: entry?.ref ?? null, description: entry?.name ?? asLine(task.name ?? evidence), ...measured, evidence, reason: this.t.asked(evidence.slice(0, 200)) };
    this.lines.push({ line, task, questions, ...(options === undefined ? {} : { options }) });
    for (const thing of task.said.things) this.asked.add(thing);
  }

  unlisted(task: Task): void {
    this.add(task, null, { ...ONE, unit: "lump_sum" }, [this.t.unlisted(asLine(task.name ?? this.job.slice(task.start, task.end)))]);
  }

  /** @returns whether the price list has it. */
  quote(task: Task, room: Room | null): boolean {
    const found = this.find(task.said, statedNumbers(task.plain).some(({ tag }) => tag === "square_foot" || tag === "square_meter"));
    const [best, second] = found;
    if (best === undefined) return false;
    const { unit, name } = best.entry;
    if (second !== undefined) {
      const options = found.map(({ entry }) => entry);
      this.add(task, null, measureFor(best.ideas, unit, task.plain, room), [this.t.which(options.slice(0, 3).map((option) => option.name).join(" / "))], options);
      return true;
    }
    let measured = measureFor(best.ideas, unit, task.plain, room);
    const isArea = measured.unit === "sq_ft" || measured.unit === "sq_m";
    if (isArea && measured.measure === "amount") this.area = measured;
    // "Wallpaper gone, 200 sq ft, then paint those walls": the same surface.
    if (isArea && measured.measure === "not_stated" && /\b(?:those|same|esas|esos|mismas?|mismos?)\b/u.test(task.plain)) measured = this.area ?? measured;
    const questions = measured.measure === "not_stated" ? [(unit === "each" ? this.t.count : this.t.size)(name)]
      : measured.measure === "walls" && measured.height === null ? [this.t.height] : [];
    this.add(task, best.entry, measured, questions);
    for (const thing of best.ideas.things) this.asked.add(thing);
    return true;
  }

  /** "No wait, make it five": the line before of the same item goes. */
  correct(): void {
    const last = this.lines.at(-1);
    const index = this.lines.findLastIndex(({ line }, position) => position < this.lines.length - 1 && line.item !== null && line.item === last?.line.item);
    if (index !== -1) this.lines.splice(index, 1);
  }

  /** "Replace the tub with a shower": taking the old one out, when the list has exactly that. */
  takeOut(task: Task, room: Room | null): void {
    const [found, second] = this.find(task.said);
    if (found !== undefined && second === undefined && [...found.ideas.things].every((thing) => task.said.things.has(thing))) this.quote(task, room);
    else this.questions.push(this.t.oldOne(this.job.slice(task.start, task.end)));
    for (const thing of task.said.things) this.asked.add(thing);
  }

  get count(): number {
    return this.lines.length;
  }

  /** Whether another line says the same work better, or said it before. */
  private isRepeated({ line, task, options }: Drafted, index: number): boolean {
    return this.lines.some((other, position) => {
      // "New cabinets, 14 feet of base and 10 of uppers" says which ones.
      if (options?.some(({ ref }) => ref === other.line.item) === true && other.task.isShare === true) return true;
      if (position === index || line.item === null || other.line.item !== line.item) return false;
      const isSameSize = SIZES.every((size) => other.line[size] === line[size]);
      if (task.isGuess === true && other.task.isGuess !== true && isSameSize) return true;
      if (line.measure === "not_stated" && other.line.measure !== "not_stated" && (task.isGuess === true || other.task.isShare === true)) return true;
      // "Walls and ceiling: two coats of paint" says the ceiling twice.
      return position < index && isSameSize && other.task.start < task.end && task.start < other.task.end;
    });
  }

  finish(remarks: readonly Remark[], isRoomPainted: boolean): RawProposal {
    const lines = this.lines.filter((each, index) => !this.isRepeated(each, index));
    const isCeilingPainted = this.entries.some(({ entry, ideas }) =>
      ideas.actions.has("paint") && ideas.things.has("ceiling") && lines.some(({ line }) => line.item === entry.ref));
    if (isRoomPainted && !isCeilingPainted && lines.some(({ task }) => task.isGuess === true)) this.questions.push(this.t.alsoPainted);
    for (const { things, start, end, linesBefore } of remarks) {
      const words = this.job.slice(start, end);
      if (linesBefore === undefined) {
        if (!hasAny(things, this.asked)) this.questions.push(this.t.remark(words));
      } else if (linesBefore === this.lines.length) {
        const plain = plainText(words);
        const room = /\bbath|\bbano/u.test(plain) ? "bathroom" : /\bkitchen|\bcocina/u.test(plain) ? "kitchen" : null;
        this.questions.push(room === null ? this.t.remark(words) : this.t[room]);
      }
    }
    return { lines: lines.map(({ line }) => line), questions: [...new Set([...lines.flatMap((each) => each.questions), ...this.questions])] };
  }
}
