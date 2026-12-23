import { DEMO_PRICES } from "@ai-quotes/db";
import { prepareRequest, proposeDraft, type DraftModel, type ListItem, type ProposedLine } from "@ai-quotes/ai";
import { EVAL_CASES, type EvalCase, type Expected } from "./cases.ts";

/** The demo price list, which is what the cases talk about. */
export const EVAL_ITEMS: readonly ListItem[] = Object.entries(DEMO_PRICES)
  .flatMap(([category, prices]) => prices.map(([name, unit]) => ({ name, unit, category, description: "" })))
  .map((item, index) => ({ ...item, id: `item-${String(index)}` }));

export interface Score {
  readonly cases: number;
  /** Cases with exactly the right lines. */
  readonly perfect: number;
  readonly expectedLines: number;
  /** Lines that are the right item with the right quantity, or rightly left to confirm. */
  readonly rightLines: number;
  /** Lines nobody asked for, or for the wrong item. */
  readonly extraLines: number;
  /** Quantities given as ready when the text did not say them. The one mistake that costs money. */
  readonly guessedQuantities: number;
  /** Ready quantities that are not what the text says. */
  readonly wrongQuantities: number;
}

export interface CaseResult {
  readonly id: string;
  readonly kind: EvalCase["kind"];
  readonly score: Score;
  readonly got: readonly string[];
  readonly expected: readonly string[];
}

const describe = (item: string | null, quantity: number | "?") => `${item ?? "(not in the list)"}: ${String(quantity)}`;
const quantityOf = (line: ProposedLine): number | "?" =>
  line.item === null || line.quantityCheck !== null ? "?" : line.quantityThousandths / 1_000;

function scoreCase(expected: readonly Expected[], lines: readonly ProposedLine[]): Score {
  const pending = [...lines];
  let [rightLines, guessedQuantities, wrongQuantities] = [0, 0, 0];
  // Exact matches first, so two lines of the same item are not crossed.
  const missed = expected.filter(([item, quantity]) => {
    const index = pending.findIndex((line) => (line.item?.name ?? null) === item && quantityOf(line) === quantity);
    if (index === -1) return true;
    pending.splice(index, 1);
    rightLines += 1;
    return false;
  });
  for (const [item, quantity] of missed) {
    const index = pending.findIndex((line) => (line.item?.name ?? null) === item);
    const [line] = index === -1 ? [] : pending.splice(index, 1);
    if (line === undefined || quantityOf(line) === "?") continue;
    if (quantity === "?") guessedQuantities += 1;
    else wrongQuantities += 1;
  }
  return {
    cases: 1,
    perfect: rightLines === expected.length && pending.length === 0 ? 1 : 0,
    expectedLines: expected.length,
    rightLines,
    extraLines: pending.length,
    guessedQuantities,
    wrongQuantities,
  };
}

export function total(scores: readonly Score[]): Score {
  const add = (key: keyof Score) => scores.reduce((sum, score) => sum + score[key], 0);
  return {
    cases: add("cases"),
    perfect: add("perfect"),
    expectedLines: add("expectedLines"),
    rightLines: add("rightLines"),
    extraLines: add("extraLines"),
    guessedQuantities: add("guessedQuantities"),
    wrongQuantities: add("wrongQuantities"),
  };
}

/** Runs every case through the same path as the product: request, model and checks. */
export async function runEvals(model: DraftModel): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  for (const { id, kind, locale, job, lines } of EVAL_CASES) {
    const prepared = prepareRequest({ locale, job, items: EVAL_ITEMS, photos: [] });
    const { proposal } = await proposeDraft(model, prepared, new AbortController().signal);
    results.push({
      id,
      kind,
      score: scoreCase(lines, proposal.lines),
      got: proposal.lines.map((line) => describe(line.item?.name ?? null, quantityOf(line))),
      expected: lines.map(([item, quantity]) => describe(item, quantity)),
    });
  }
  return results;
}
