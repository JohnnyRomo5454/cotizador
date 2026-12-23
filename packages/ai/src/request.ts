import { lineTextSchema, longTextSchema, searchKey, type Locale, type Unit } from "@ai-quotes/domain";
import { z } from "zod";
import type { CatalogEntry, DraftPhoto, DraftRequest } from "./model.ts";
import { hideMoney } from "./money-text.ts";

export const MAX_JOB_LENGTH = 5_000;
export const jobTextSchema = longTextSchema(MAX_JOB_LENGTH).pipe(z.string().min(1));

/** What the draft needs to know of a price list item. The caller may pass more; it is not read. */
export interface ListItem {
  readonly id: string;
  readonly name: string;
  readonly unit: Unit;
  readonly category: string;
  readonly description: string;
}

/** Longer lists are cut to what looks related to the job, to bound the cost of a call. */
export const MAX_CATALOG = 400;
const MAX_ITEM_DESCRIPTION = 160;

const wordsOf = (text: string) => new Set(searchKey(text).match(/[\p{L}\p{N}]{3,}/gu) ?? []);

/** Keeps the items that share the most words with the job, in the order of the list. */
export function relatedItems<T extends ListItem>(items: readonly T[], job: string, limit = MAX_CATALOG): T[] {
  if (items.length <= limit) return [...items];
  const wanted = wordsOf(job);
  const score = (item: ListItem) => {
    let shared = 0;
    for (const word of wordsOf(`${item.name} ${item.category} ${item.description}`)) {
      if (wanted.has(word)) shared += 1;
    }
    return shared;
  };
  return items
    .map((item, position) => ({ item, position, score: score(item) }))
    .sort((a, b) => b.score - a.score || a.position - b.position)
    .slice(0, limit)
    .sort((a, b) => a.position - b.position)
    .map(({ item }) => item);
}

export interface PreparedRequest {
  readonly request: DraftRequest;
  /** What each `ref` of the request stands for. */
  readonly items: ReadonlyMap<string, ListItem>;
}

/**
 * Builds what a model receives, naming each field it copies: no id, price or
 * cost can reach a model because someone added a field somewhere else.
 */
export function prepareRequest(input: {
  readonly locale: Locale;
  readonly job: string;
  readonly items: readonly ListItem[];
  readonly photos: readonly DraftPhoto[];
}): PreparedRequest {
  const items = new Map<string, ListItem>();
  const catalog = relatedItems(input.items, input.job).map((item, index): CatalogEntry => {
    const ref = `i${String(index + 1)}`;
    items.set(ref, item);
    return {
      ref,
      name: hideMoney(item.name),
      unit: item.unit,
      category: hideMoney(item.category),
      description: hideMoney(item.description).slice(0, MAX_ITEM_DESCRIPTION),
    };
  });
  const photos = input.photos.map(({ type, bytes }) => ({ type, bytes }));
  return { request: { locale: input.locale, job: hideMoney(input.job), catalog, photos }, items };
}

/** Free text of a model as one safe line, or `null` when nothing useful is left. */
export function modelLine(text: string, maxLength: number): string | null {
  const flat = text.replace(/\s+/gu, " ").trim();
  const cut = flat.length > maxLength ? `${flat.slice(0, maxLength - 1).trimEnd()}…` : flat;
  // Cutting may leave half of a character.
  const result = lineTextSchema(maxLength).safeParse(cut.replace(/\p{Surrogate}/gu, ""));
  return result.success ? result.data : null;
}
