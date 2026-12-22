import { z } from "zod";
import { DataError } from "./errors.ts";

/** Drivers return 64-bit integers as numbers, bigints or strings. All become exact numbers. */
export const integerColumn = z
  .union([z.number(), z.bigint(), z.string().regex(/^-?\d+$/)])
  .transform(Number)
  .pipe(z.int());

export const timestampColumn = z
  .union([z.date(), z.string()])
  .transform((value) => new Date(value))
  .pipe(z.date());

export function parseRows<T extends z.ZodType>(schema: T, rows: unknown[]): z.infer<T>[] {
  return z.array(schema).parse(rows);
}

/** Validates a single row. */
export function parseRow<T extends z.ZodType>(schema: T, rows: unknown[]): z.infer<T> {
  const [row] = parseRows(schema, rows);
  if (row === undefined) throw new DataError("not_found");
  return row;
}

export interface PageRequest {
  readonly limit: number;
  readonly offset: number;
}

export interface Page<T> {
  readonly items: T[];
  /** How many match in total. */
  readonly total: number;
}

/** Every word of `$n` must appear in `search_text`. No wildcards, so nothing to escape. */
export function matchesAllWords(parameter: string, column = "search_text"): string {
  return `NOT EXISTS (
    SELECT FROM unnest(string_to_array(${parameter}::text, ' ')) AS word
    WHERE strpos(${column}, word) = 0
  )`;
}
