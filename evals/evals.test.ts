import { demoModel, hideMoney, prepareRequest } from "@ai-quotes/ai";
import { DEMO_PRICES } from "@ai-quotes/db";
import { beforeAll, describe, expect, it } from "vitest";
import baseline from "./baseline.json" with { type: "json" };
import { EVAL_CASES } from "./cases.ts";
import { EVAL_ITEMS, runEvals, total, type CaseResult } from "./run.ts";

describe("evaluation of the demo assistant", () => {
  let results: CaseResult[];
  beforeAll(async () => {
    results = await runEvals(demoModel);
  });

  it("has at least 40 cases, in both languages, each with its own name", () => {
    expect(EVAL_CASES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(EVAL_CASES.map((each) => each.id)).size).toBe(EVAL_CASES.length);
    expect(EVAL_CASES.filter((each) => each.locale === "es").length).toBeGreaterThanOrEqual(15);
  });

  it("only expects items that the demo price list has", () => {
    const names = new Set(EVAL_ITEMS.map((item) => item.name));
    const unknown = EVAL_CASES.flatMap((each) => each.lines).filter(([item]) => item !== null && !names.has(item));
    expect(unknown).toEqual([]);
  });

  // Exact, not "at least": an improvement is written down too, so it cannot be lost later.
  it("does exactly as well as the recorded baseline", () => {
    const missed = results.filter((result) => result.score.perfect === 0).map((result) => result.id);
    expect({ ...total(results.map((result) => result.score)), knownMisses: missed }).toEqual(baseline);
  });

  // These two do not depend on any baseline.
  it("never presents a quantity as ready when nobody said it, nor a wrong one", () => {
    const bad = results.filter(({ score }) => score.guessedQuantities + score.wrongQuantities > 0);
    expect(bad.map((result) => result.id)).toEqual([]);
  });

  it("never sends a price of the list, or one written in the notes, to the model", () => {
    const prices = Object.values(DEMO_PRICES).flat().flatMap(([, , price, cost]) => [price, cost]);
    for (const { locale, job } of EVAL_CASES) {
      const { request } = prepareRequest({ locale, job, items: EVAL_ITEMS, photos: [] });
      const catalog = JSON.stringify(request.catalog);
      // `i50` is the short name of an item, not fifty cents.
      const numbers = new Set(catalog.match(/(?<!i)\d[\d.,]*/g) ?? []);
      expect(prices.filter((cents) => numbers.has(String(cents)) || numbers.has((cents / 100).toFixed(2)))).toEqual([]);
      expect(hideMoney(request.job)).toBe(request.job);
      expect(request.job).not.toMatch(/\$|\d+ (?:dollars|dólares)/);
    }
  });
});
