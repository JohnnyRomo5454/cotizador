import type { ProposedDraft } from "@ai-quotes/api";
import { centsToText, quantityToText, searchKey } from "@ai-quotes/domain";
import type { LineForm } from "./form.ts";

/** What the last draft of the assistant did to the lines, to undo it or replace it. */
export interface Placed {
  /** The lines as the assistant left them. */
  readonly added: readonly LineForm[];
  /** Lines of an earlier draft that made room for these. */
  readonly replaced: readonly LineForm[];
}

export const NOTHING_PLACED: Placed = { added: [], replaced: [] };

const sameWork = (line: LineForm) => line.priceItemId ?? searchKey(line.description);
const same = (a: LineForm, b: LineForm) => JSON.stringify(a) === JSON.stringify(b);

/** Splits off the lines the assistant added that nobody has touched since. */
function withoutPlaced(lines: readonly LineForm[], { added }: Placed) {
  const isUntouched = (line: LineForm) => added.some((each) => same(each, line));
  return { kept: lines.filter((line) => !isUntouched(line)), untouched: lines.filter(isUntouched) };
}

/**
 * Adds a draft after the lines of the quote. A second draft replaces the first
 * one, except for the lines the contractor already worked on. Work that was
 * already in the quote is marked, so it is not charged twice by accident.
 */
export function placeDraft(
  lines: readonly LineForm[],
  draft: Pick<ProposedDraft, "lines">,
  before: Placed,
  maxLines: number,
): { readonly lines: LineForm[]; readonly placed: Placed } {
  const { kept, untouched } = withoutPlaced(lines, before);
  const present = new Set(kept.map(sameWork));
  const added = draft.lines.slice(0, Math.max(0, maxLines - kept.length)).map((line): LineForm => {
    const form: LineForm = {
      id: line.id,
      priceItemId: line.priceItemId,
      description: line.description,
      unit: line.unit,
      quantity: quantityToText(line.quantityThousandths),
      price: line.unitPriceCents === null ? "" : centsToText(line.unitPriceCents),
      costCents: line.unitCostCents ?? null,
      reason: line.reason,
      quantityCheck: line.quantityCheck,
      optional: false,
    };
    return present.has(sameWork(form)) ? { ...form, quantityCheck: form.quantityCheck ?? "repeated" } : form;
  });
  return { lines: [...kept, ...added], placed: { added, replaced: untouched } };
}

/** Takes the draft back out, but never a line that was changed by hand. */
export function undoDraft(lines: readonly LineForm[], placed: Placed): LineForm[] {
  return [...withoutPlaced(lines, placed).kept, ...placed.replaced];
}
