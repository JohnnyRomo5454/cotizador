import {
  convertMeasure, formatMeasure, measureQuantity, quantityToText, searchKey,
  type LengthSystem, type Locale, type Measure, type QuantityCheck, type Unit,
} from "@ai-quotes/domain";
import { z } from "zod";
import { hasSeveralSizes, plainText, statedNumbers, type NumberTag, type StatedNumber } from "./measures-in-text.ts";
import { ModelError, rawLineSchema, type DraftRequest, type RawLine } from "./model.ts";
import { hideMoney, mentionsMoney } from "./money-text.ts";
import { modelLine, type ListItem, type PreparedRequest } from "./request.ts";

/** A line ready to be shown to the contractor. It never says anything about its price. */
export interface ProposedLine {
  /** The item of the company's list, or `null` for work that is not in it. */
  readonly item: ListItem | null;
  readonly description: string;
  readonly unit: Unit;
  readonly quantityThousandths: number;
  readonly quantityCheck: QuantityCheck | null;
  readonly reason: string;
}

export interface DraftProposal {
  readonly lines: readonly ProposedLine[];
  readonly questions: readonly string[];
}

export const MAX_PROPOSED_LINES = 60;
const MAX_QUESTIONS = 8;
const MAX_REASON = 300;

/** Beyond this the number may well be right, but a person should look at it. In whole units. */
const USUAL_MAXIMUM: Readonly<Record<Unit, number>> = {
  hour: 1_000, each: 100, sq_ft: 20_000, sq_m: 2_000, linear_ft: 5_000, lump_sum: 1,
};

const looseShape = z.object({ lines: z.array(z.unknown()), questions: z.array(z.unknown()).catch([]) });

/** Text to look for a quote in: same words, whatever the punctuation and spacing. */
const comparable = (text: string) => ` ${searchKey(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

const inThousandths = (value: number | null): number | null => {
  if (value === null || !Number.isFinite(value)) return null;
  const scaled = value * 1_000;
  const rounded = Math.round(scaled);
  return Math.abs(scaled - rounded) < 1e-6 * Math.max(1, Math.abs(scaled)) ? rounded : null;
};

type Support =
  | "yes"
  /** The number is there, but it does not say what it measures. */
  | "unclear"
  | "no";

function supportOf(value: number, numbers: readonly StatedNumber[], clear: readonly NumberTag[], unclear: readonly NumberTag[]): Support {
  const tags = numbers.filter((number) => number.thousandths === value).map((number) => number.tag);
  if (tags.some((tag) => clear.includes(tag))) return "yes";
  return tags.some((tag) => unclear.includes(tag)) ? "unclear" : "no";
}

/** What a number says it measures, when it is a length or an area in each system. */
const SYSTEM_TAGS: Readonly<Record<LengthSystem, Readonly<Record<"length" | "area", NumberTag>>>> = {
  feet: { length: "foot", area: "square_foot" },
  meters: { length: "meter", area: "square_meter" },
};

interface Quantity {
  readonly quantityThousandths: number;
  readonly quantityCheck: QuantityCheck | null;
  /** How it was worked out, when it was: `2 × (12 + 15) × 8 = 432`. */
  readonly sum?: string;
}
const MISSING: Quantity = { quantityThousandths: 0, quantityCheck: "missing" };

/** Reads a model's answer against what the contractor really said. */
class Checker {
  private readonly job: string;
  private readonly numbers: readonly StatedNumber[];
  private readonly usesMeters: boolean;
  private readonly hasSeveralSizes: boolean;
  private readonly locale: Locale;

  constructor(request: DraftRequest) {
    this.locale = request.locale;
    this.job = comparable(request.job);
    const plain = plainText(request.job);
    this.numbers = statedNumbers(plain);
    this.hasSeveralSizes = hasSeveralSizes(plain);
    this.usesMeters = this.numbers.some(({ tag }) => tag === "meter" || tag === "square_meter");
  }

  /** The words the line is based on, only when the contractor did say them. */
  evidenceOf(line: RawLine): string | null {
    const quote = line.evidence === null ? "" : comparable(line.evidence);
    return quote.trim() !== "" && this.job.includes(quote) ? (line.evidence ?? "").trim() : null;
  }

  quantity(line: RawLine, unit: Unit, evidence: string | null): Quantity {
    if (unit === "lump_sum") {
      return { quantityThousandths: 1_000, quantityCheck: evidence === null ? "not_stated" : null };
    }
    const found =
      unit === "each" ? this.pieces(line, evidence) : unit === "hour" ? this.hours(line, evidence) : this.size(line, unit);
    if (found.quantityCheck !== null) return found;
    // The numbers are real, but nobody asked for this work with those words.
    if (evidence === null) return { ...found, quantityCheck: "not_stated" };
    return found.quantityThousandths > USUAL_MAXIMUM[unit] * 1_000 ? { ...found, quantityCheck: "unusual" } : found;
  }

  /** One is what "replace the toilet" means; any other count has to be in the words that ask for it. */
  private pieces(line: RawLine, evidence: string | null): Quantity {
    if (line.measure !== "amount" || line.unit !== "each") return MISSING;
    const amount = inThousandths(line.amount);
    const quantity = amount === null ? null : measureQuantity({ kind: "amount", amount });
    if (quantity === null || quantity % 1_000 !== 0) return MISSING;
    const nearby = evidence === null ? [] : statedNumbers(plainText(evidence));
    const stated = evidence !== null && (quantity === 1_000 || supportOf(quantity, nearby, ["none"], []) === "yes");
    return { quantityThousandths: quantity, quantityCheck: stated ? null : "not_stated" };
  }

  private hours(line: RawLine, evidence: string | null): Quantity {
    if (line.measure !== "amount" || line.unit !== "hour") return MISSING;
    const amount = inThousandths(line.amount);
    const quantity = amount === null ? null : measureQuantity({ kind: "amount", amount });
    if (quantity === null || supportOf(quantity, this.numbers, ["hour"], []) === "no") return MISSING;
    const nearby = evidence === null ? [] : statedNumbers(plainText(evidence));
    const isNear = supportOf(quantity, nearby, ["hour"], []) === "yes";
    return { quantityThousandths: quantity, quantityCheck: isNear ? null : "not_stated" };
  }

  /** Lengths and areas are worked out here, from numbers that must be in the text. */
  private size(line: RawLine, unit: "sq_ft" | "sq_m" | "linear_ft"): Quantity {
    const isArea = unit !== "linear_ft";
    const isAreaSaid = line.unit === "sq_ft" || line.unit === "sq_m";
    if (isAreaSaid !== isArea || (!isArea && line.unit !== "linear_ft")) return MISSING;
    const [length, width, height, amount] = [line.length, line.width, line.height, line.amount].map(inThousandths);
    let measure: Measure;
    let used: number[];
    if (line.measure === "amount") {
      if (!amount) return MISSING;
      measure = { kind: "amount", amount };
      used = [amount];
    } else {
      if (line.measure === "not_stated" || (line.measure === "perimeter") === isArea || !length || !width) return MISSING;
      if (line.measure === "walls") {
        if (!height) return MISSING;
        measure = { kind: "walls", length, width, height };
        used = [length, width, height];
      } else {
        measure = { kind: line.measure, length, width };
        used = [length, width];
      }
    }
    const count = line.count === null ? 1_000 : inThousandths(line.count);
    if (count === null || count % 1_000 !== 0) return MISSING;
    // "Two bedrooms, 12x15 and 10x10" are not two of the first one.
    const mixesRooms = count !== 1_000 && this.hasSeveralSizes;
    if (count !== 1_000 && supportOf(count, this.numbers, ["none"], []) === "no") return MISSING;

    // The notes decide whether these are feet or meters, not the model. First the system of the price.
    const wanted: LengthSystem = unit === "sq_m" ? "meters" : "feet";
    const kind = measure.kind === "amount" && isArea ? "area" : "length";
    const readings = ([wanted, wanted === "feet" ? "meters" : "feet"] as const).map((system) => ({
      system,
      support: used.map((value) => supportOf(value, this.numbers, [SYSTEM_TAGS[system][kind]], ["none"])),
    }));
    const said = readings.find(({ support }) => support.every((each) => each === "yes")) ?? readings.find(({ support }) => !support.includes("no"));
    if (said === undefined) return MISSING;
    const quantity = measureQuantity(measure, count);
    if (quantity === null) return MISSING;
    // "12 x 15" is feet for whoever prices by the foot, unless meters are around.
    const isAssumed = said.support.includes("unclear") && (unit === "sq_m" || this.usesMeters);
    const isMisread = isArea && line.unit !== (said.system === "feet" ? "sq_ft" : "sq_m");
    return {
      ...this.inUnit(quantity, unit, measure.kind === "amount" ? null : sumText(measure, count), said.system === wanted ? null : wanted),
      quantityCheck: isAssumed || isMisread || mixesRooms ? "not_stated" : null,
    };
  }

  /** The quantity in the unit of the price, and how it was worked out. `to` is null when it already is in that unit. */
  private inUnit(quantity: number, unit: "sq_ft" | "sq_m" | "linear_ft", sum: string | null, to: LengthSystem | null) {
    if (to === null) return { quantityThousandths: quantity, ...(sum === null ? {} : { sum: `${sum} = ${quantityToText(quantity)}` }) };
    const kind = unit === "linear_ft" ? "length" : "area";
    const converted = convertMeasure(quantity, kind, to);
    const other = kind === "length" ? `${quantityToText(quantity)} m` : formatMeasure(quantity, to === "feet" ? "sq_m" : "sq_ft", this.locale);
    return { quantityThousandths: converted, sum: [sum, other, formatMeasure(converted, unit, this.locale)].filter((part) => part !== null).join(" = ") };
  }
}

/** `2 × (12 + 15) × 8`, so that the contractor can check a quantity at a glance. */
function sumText(measure: Exclude<Measure, { kind: "amount" }>, count: number): string {
  const length = quantityToText(measure.length);
  const width = quantityToText(measure.width);
  const once =
    measure.kind === "area"
      ? `${length} × ${width}`
      : `2 × (${length} + ${width})${measure.kind === "walls" ? ` × ${quantityToText(measure.height)}` : ""}`;
  return count === 1_000 ? once : `${quantityToText(count)} × ${measure.kind === "area" ? once : `[${once}]`}`;
}

function checkLine(raw: RawLine, checker: Checker, items: PreparedRequest["items"]): ProposedLine | null {
  const item = (raw.item === null ? undefined : items.get(raw.item)) ?? null;
  const evidence = checker.evidenceOf(raw);
  // An item keeps the name and unit of the list. Anything else is described, never priced.
  const description = item?.name ?? modelLine(hideMoney(raw.description), 500) ?? modelLine(evidence ?? "", 500);
  if (description === null) return null;
  const unit = item?.unit ?? raw.unit;
  const reason = mentionsMoney(raw.reason) ? null : modelLine(raw.reason, MAX_REASON);
  const { sum, ...quantity } = checker.quantity(raw, unit, evidence);
  const why = reason ?? modelLine(evidence ?? "", MAX_REASON) ?? description.slice(0, MAX_REASON);
  const ending = sum === undefined ? "" : ` ${sum}`;
  return { item, description, unit, ...quantity, reason: `${why.slice(0, MAX_REASON - ending.length)}${ending}` };
}

/**
 * Turns whatever a model answered into a proposal that can be trusted to
 * follow the rules: items exist in the list that was sent, quantities come
 * from what the contractor said, and nothing speaks about money.
 *
 * @throws {ModelError} when the answer is not a proposal at all.
 */
export function checkProposal(output: unknown, { request, items }: PreparedRequest): DraftProposal {
  const shape = looseShape.safeParse(output);
  if (!shape.success) throw new ModelError("unusable_answer", null);
  const readable = shape.data.lines.flatMap((line) => {
    const result = rawLineSchema.safeParse(line);
    return result.success ? [result.data] : [];
  });
  if (readable.length === 0 && shape.data.lines.length > 0) throw new ModelError("unusable_answer", null);

  const checker = new Checker(request);
  const lines = new Map<string, ProposedLine>();
  for (const raw of readable) {
    const line = checkLine(raw, checker, items);
    if (line === null) continue;
    // The same work said twice. Two rooms with different measures stay apart.
    const key = JSON.stringify([line.item?.id ?? line.description, line.quantityThousandths, comparable(raw.evidence ?? "")]);
    if (!lines.has(key)) lines.set(key, line);
    if (lines.size === MAX_PROPOSED_LINES) break;
  }
  const questions = shape.data.questions.flatMap((question) => {
    const text = typeof question === "string" && !mentionsMoney(question) ? modelLine(question, MAX_REASON) : null;
    return text === null ? [] : [text];
  });
  return { lines: [...lines.values()], questions: [...new Set(questions)].slice(0, MAX_QUESTIONS) };
}
