import { describe, expect, it } from "vitest";
import {
  findRecognizer,
  startDictation,
  withDictation,
  type DictationProblem,
  type Recognizer,
} from "../src/editor/dictation.ts";
import { liveTotals, readForm, type LineForm, type QuoteForm } from "../src/editor/form.ts";
import { NOTHING_PLACED, placeDraft, undoDraft } from "../src/editor/proposal.ts";
import { backupSchema } from "../src/editor/saver.ts";

const TOILET = "00000000-0000-4000-8000-0000000000a1";
let next = 0;
const id = () => {
  next += 1;
  return `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
};
const proposed = (changes: object = {}) => ({
  id: id(), priceItemId: TOILET, description: "Install toilet", unit: "each" as const, quantityThousandths: 1_000,
  quantityCheck: null, reason: "You wrote it.", unitPriceCents: 38_000, unitCostCents: 21_000, ...changes,
});
const unlisted = (description: string) =>
  proposed({ priceItemId: null, description, unit: "lump_sum", unitPriceCents: null, unitCostCents: null });
const mine = (changes: Partial<LineForm> = {}): LineForm => ({
  id: id(), priceItemId: null, description: "My own line", unit: "each", quantity: "2", price: "10", costCents: null,
  reason: null, quantityCheck: null, optional: false, ...changes,
});
const quote = (lines: LineForm[]): QuoteForm => ({
  customerId: id(), title: "Job", notes: "", privateNotes: "", validityDays: "30", lines, taxes: [],
  discount: { kind: "none", value: "" }, deposit: { kind: "none", value: "" },
});

describe("putting a draft in the quote", () => {
  it("adds it after what is there, with the price of the list and what is left to confirm", () => {
    const first = mine();
    const { lines } = placeDraft([first], { lines: [proposed(), unlisted("Hang a swing")] }, NOTHING_PLACED, 500);
    expect(lines).toMatchObject([
      first,
      { description: "Install toilet", quantity: "1", price: "380.00", costCents: 21_000, reason: "You wrote it.", quantityCheck: null },
      { description: "Hang a swing", price: "", costCents: null },
    ]);
    const form = quote(lines);
    expect(readForm(form, "USD").draft?.lines[1]).toMatchObject({ reason: "You wrote it.", quantityThousandths: 1_000 });
    expect(liveTotals(form, "USD")?.totals.issues).toEqual([{ code: "line_without_price", lineId: lines[2]?.id }]);
  });

  it("marks work that was already in the quote, listed or not", () => {
    const present = [mine({ priceItemId: TOILET, description: "Toilet, renamed" }), mine({ description: "hang a  SWING" })];
    const { lines } = placeDraft(present, { lines: [proposed(), unlisted("Hang a swing"), unlisted("Other")] }, NOTHING_PLACED, 500);
    expect(lines.map((line) => line.quantityCheck)).toEqual([null, null, "repeated", "repeated", null]);
    expect(liveTotals(quote(lines), "USD")?.totals.issues).toContainEqual({ code: "quantity_to_confirm", lineId: lines[2]?.id });
  });

  it("replaces an earlier draft but keeps the lines the contractor worked on", () => {
    const own = mine();
    const first = placeDraft([own], { lines: [proposed(), unlisted("Shelf")] }, NOTHING_PLACED, 500);
    const edited = first.lines.map((line) => (line.description === "Shelf" ? { ...line, price: "90" } : line));
    const second = placeDraft(edited, { lines: [proposed({ quantityThousandths: 2_000 })] }, first.placed, 500);
    expect(second.lines.map((line) => [line.description, line.quantity, line.price])).toEqual([
      ["My own line", "2", "10"],
      ["Shelf", "1", "90"],
      ["Install toilet", "2", "380.00"],
    ]);
    // Undoing goes back to the draft that was replaced.
    expect(undoDraft(second.lines, second.placed).map((line) => line.quantity)).toEqual(["2", "1", "1"]);
  });

  it("undoes only what nobody changed since", () => {
    const own = mine();
    const { lines, placed } = placeDraft([own], { lines: [proposed(), unlisted("Shelf")] }, NOTHING_PLACED, 500);
    const edited = lines.map((line) => (line.description === "Shelf" ? { ...line, quantity: "3" } : line));
    expect(undoDraft(edited, placed).map((line) => line.description)).toEqual(["My own line", "Shelf"]);
    expect(undoDraft(lines, placed)).toEqual([own]);
  });

  it("never goes over the lines a quote can hold", () => {
    const { lines, placed } = placeDraft([mine(), mine()], { lines: [proposed(), proposed()] }, NOTHING_PLACED, 3);
    expect(lines).toHaveLength(3);
    expect(placed.added).toHaveLength(1);
  });

  it("still opens text that this device kept before the assistant existed", () => {
    const { reason: _reason, quantityCheck: _check, ...old } = mine();
    const backup = backupSchema.parse({ revision: 1, sent: null, form: { ...quote([]), lines: [old] } });
    expect(backup.form.lines[0]).toMatchObject({ reason: null, quantityCheck: null, optional: false });
  });
});

/** Stands in for the browser's recognizer: the test decides what is heard. */
class FakeRecognizer implements Recognizer {
  static last: FakeRecognizer;
  static refuses = false;
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: Recognizer["onresult"] = null;
  onerror: Recognizer["onerror"] = null;
  onend: Recognizer["onend"] = null;
  calls: string[] = [];
  constructor() {
    FakeRecognizer.last = this;
  }
  start() {
    if (FakeRecognizer.refuses) throw new Error("already started");
    this.calls.push("start");
  }
  stop() {
    this.calls.push("stop");
  }
  abort() {
    this.calls.push("abort");
  }
  hear(...pieces: string[]) {
    this.onresult?.({ results: pieces.map((transcript) => [{ transcript }]) });
  }
}

describe("dictation", () => {
  const listen = () => {
    const heard: string[] = [];
    const ends: (DictationProblem | null)[] = [];
    const session = startDictation(FakeRecognizer, "es-US", {
      onText: (text) => heard.push(text),
      onEnd: (problem) => ends.push(problem),
    });
    return { heard, ends, session, recognizer: FakeRecognizer.last };
  };

  it("finds the recognizer with or without its prefix, and none where there is none", () => {
    expect(findRecognizer({ webkitSpeechRecognition: FakeRecognizer })).toBe(FakeRecognizer);
    expect(findRecognizer({ SpeechRecognition: FakeRecognizer })).toBe(FakeRecognizer);
    expect(findRecognizer({})).toBeNull();
  });

  it("gives the whole text each time, so nothing is written twice", () => {
    const { heard, ends, session, recognizer } = listen();
    expect(recognizer).toMatchObject({ lang: "es-US", continuous: true, interimResults: true });
    recognizer.hear("pintar");
    recognizer.hear("pintar las paredes");
    recognizer.hear("pintar las paredes", " y el techo ");
    expect(heard).toEqual(["pintar", "pintar las paredes", "pintar las paredes y el techo"]);
    session.stop();
    recognizer.hear("pintar las paredes y el techo blanco");
    recognizer.onend?.();
    expect(heard.at(-1)).toBe("pintar las paredes y el techo blanco");
    expect(ends).toEqual([null]);
  });

  it.each([
    ["not-allowed", "blocked"],
    ["service-not-allowed", "blocked"],
    ["audio-capture", "no_microphone"],
    ["network", "failed"],
    ["toString", "failed"],
    ["no-speech", null],
    ["aborted", null],
  ])("explains the error %s as %s", (error, problem) => {
    const { ends, recognizer } = listen();
    recognizer.onerror?.({ error });
    recognizer.onend?.();
    recognizer.onend?.();
    expect(ends).toEqual([problem]);
  });

  it("ignores what arrives after it was cancelled", () => {
    const { heard, ends, session, recognizer } = listen();
    session.cancel();
    session.cancel();
    recognizer.hear("late words");
    recognizer.onend?.();
    expect([heard, ends, recognizer.calls]).toEqual([[], [null], ["start", "abort"]]);
  });

  it("says so when the browser refuses to start", () => {
    FakeRecognizer.refuses = true;
    const { ends, session } = listen();
    FakeRecognizer.refuses = false;
    expect(ends).toEqual(["failed"]);
    expect(session.isOver()).toBe(true);
  });

  it("goes after what was already written, within the limit", () => {
    expect(withDictation("", "paint", 100)).toBe("paint");
    expect(withDictation("First.", "paint", 100)).toBe("First. paint");
    expect(withDictation("First.\n", "paint", 100)).toBe("First.\npaint");
    expect(withDictation("First.", "", 100)).toBe("First.");
    expect(withDictation("First.", "paint", 9)).toBe("First. pa");
  });
});
