import {
  priceItemInputSchema,
  priceItemKey,
  readPriceCsv,
  searchKey,
  unitSchema,
  type ImportColumn,
  type ImportFileError,
  type ImportRow,
  type PriceItemInput,
} from "@ai-quotes/domain";
import { z } from "zod";
import { getCompany } from "./companies.ts";
import type { TenantTransaction } from "./database.ts";
import { DataError } from "./errors.ts";
import { integerColumn, matchesAllWords, parseRow, parseRows, type Page, type PageRequest } from "./rows.ts";

const priceItemSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  category: z.string(),
  unit: unitSchema,
  unitPriceCents: integerColumn,
  unitCostCents: integerColumn.nullable(),
  archived: z.boolean(),
  revision: integerColumn,
});
export type PriceItem = z.infer<typeof priceItemSchema>;

const COLUMNS = `id, name, description, category, unit, unit_price_cents AS "unitPriceCents",
  unit_cost_cents AS "unitCostCents", archived, revision`;

function values(input: PriceItemInput): unknown[] {
  return [
    input.name,
    input.description,
    input.category,
    input.unit,
    input.unitPriceCents,
    input.unitCostCents,
    priceItemKey(input),
    searchKey(`${input.name} ${input.category} ${input.description}`),
  ];
}

/** Changes to the list take turns, so a duplicate is always seen before it is written. */
async function lockPriceList(tx: TenantTransaction): Promise<void> {
  await tx.query("SELECT pg_advisory_xact_lock(hashtext('price-list:' || $1::text))", [tx.tenantId]);
}

async function findActiveByKey(tx: TenantTransaction, key: string): Promise<PriceItem | undefined> {
  const rows = await tx.query(
    `SELECT ${COLUMNS} FROM price_item WHERE unique_key = $1 AND NOT archived`,
    [key],
  );
  return parseRows(priceItemSchema, rows)[0];
}

async function refuseDuplicate(tx: TenantTransaction, key: string, ownId: string): Promise<void> {
  const existing = await findActiveByKey(tx, key);
  if (existing !== undefined && existing.id !== ownId) throw new DataError("duplicate_price_item");
}

async function insertPriceItem(tx: TenantTransaction, id: string, input: PriceItemInput) {
  const rows = await tx.query(
    `INSERT INTO price_item (name, description, category, unit, unit_price_cents,
       unit_cost_cents, unique_key, search_text, id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${COLUMNS}`,
    [...values(input), id],
  );
  return parseRow(priceItemSchema, rows);
}

async function replacePriceItem(tx: TenantTransaction, id: string, input: PriceItemInput) {
  const rows = await tx.query(
    `UPDATE price_item SET name = $1, description = $2, category = $3, unit = $4,
       unit_price_cents = $5, unit_cost_cents = $6, unique_key = $7, search_text = $8,
       revision = revision + 1
     WHERE id = $9 RETURNING ${COLUMNS}`,
    [...values(input), id],
  );
  return parseRow(priceItemSchema, rows);
}

export async function createPriceItem(
  tx: TenantTransaction,
  id: string,
  input: PriceItemInput,
): Promise<PriceItem> {
  const item = priceItemInputSchema.parse(input);
  await lockPriceList(tx);
  await refuseDuplicate(tx, priceItemKey(item), id);
  return insertPriceItem(tx, id, item);
}

export async function getPriceItem(tx: TenantTransaction, id: string): Promise<PriceItem> {
  return parseRow(
    priceItemSchema,
    await tx.query(`SELECT ${COLUMNS} FROM price_item WHERE id = $1`, [id]),
  );
}

async function getAtRevision(tx: TenantTransaction, id: string, revision: number) {
  const current = await getPriceItem(tx, id);
  if (current.revision !== revision) throw new DataError("changed_by_someone_else");
  return current;
}

/** Quotes keep the price they were created with. */
export async function updatePriceItem(
  tx: TenantTransaction,
  id: string,
  revision: number,
  input: PriceItemInput,
): Promise<PriceItem> {
  const item = priceItemInputSchema.parse(input);
  await lockPriceList(tx);
  const current = await getAtRevision(tx, id, revision);
  if (!current.archived) await refuseDuplicate(tx, priceItemKey(item), id);
  return replacePriceItem(tx, id, item);
}

export async function setPriceItemArchived(
  tx: TenantTransaction,
  id: string,
  revision: number,
  archived: boolean,
): Promise<PriceItem> {
  await lockPriceList(tx);
  const current = await getAtRevision(tx, id, revision);
  if (!archived) await refuseDuplicate(tx, priceItemKey(current), id);
  const rows = await tx.query(
    `UPDATE price_item SET archived = $1, revision = revision + 1 WHERE id = $2 RETURNING ${COLUMNS}`,
    [archived, id],
  );
  return parseRow(priceItemSchema, rows);
}

/** The whole active list, in a stable order. */
export async function listActivePriceItems(tx: TenantTransaction): Promise<PriceItem[]> {
  return parseRows(
    priceItemSchema,
    await tx.query(`SELECT ${COLUMNS} FROM price_item WHERE NOT archived ORDER BY category, search_text, id`),
  );
}

export interface PriceItemFilter {
  readonly search: string;
  readonly archived: boolean;
}

export async function listPriceItems(
  tx: TenantTransaction,
  filter: PriceItemFilter,
  page: PageRequest,
): Promise<Page<PriceItem>> {
  const where = `archived = $1 AND ${matchesAllWords("$2")}`;
  const params = [filter.archived, searchKey(filter.search)];
  const items = await tx.query(
    `SELECT ${COLUMNS} FROM price_item WHERE ${where}
     ORDER BY category, search_text, id LIMIT $3 OFFSET $4`,
    [...params, page.limit, page.offset],
  );
  const count = await tx.query(`SELECT count(*) AS total FROM price_item WHERE ${where}`, params);
  return {
    items: parseRows(priceItemSchema, items),
    total: parseRow(z.object({ total: integerColumn }), count).total,
  };
}

export type ImportAction = "create" | "update" | "unchanged" | "error";

export type PlannedRow = ImportRow & {
  readonly action: ImportAction;
  /** The item this row would replace, when there is one. */
  readonly existing: PriceItem | null;
};

export type ImportPlan =
  | { readonly ok: false; readonly error: ImportFileError }
  | {
      readonly ok: true;
      readonly rows: readonly PlannedRow[];
      readonly ignoredColumns: readonly string[];
      readonly counts: Readonly<Record<ImportAction, number>>;
    };

function isSame(existing: PriceItem, item: PriceItemInput): boolean {
  return (Object.keys(item) as (keyof PriceItemInput)[]).every((key) => existing[key] === item[key]);
}

/** Works out what importing a file would do. Changes nothing. */
export async function planPriceImport(tx: TenantTransaction, csv: string): Promise<ImportPlan> {
  const file = readPriceCsv(csv, (await getCompany(tx)).currency);
  if (!file.ok) return file;
  const active = parseRows(
    priceItemSchema,
    await tx.query(`SELECT ${COLUMNS} FROM price_item WHERE NOT archived`),
  );
  const byKey = new Map(active.map((item) => [priceItemKey(item), item]));

  const counts = { create: 0, update: 0, unchanged: 0, error: 0 };
  const rows = file.rows.map((row): PlannedRow => {
    if (row.item === null) {
      counts.error += 1;
      return { ...row, action: "error", existing: null };
    }
    const existing = byKey.get(priceItemKey(row.item)) ?? null;
    if (existing === null) {
      counts.create += 1;
      return { ...row, action: "create", existing };
    }
    // A file without a cost column says nothing about costs, so they stay.
    const has = (column: ImportColumn) => file.columns.includes(column);
    const item: PriceItemInput = {
      ...row.item,
      description: has("description") ? row.item.description : existing.description,
      category: has("category") ? row.item.category : existing.category,
      unitCostCents: has("cost") ? row.item.unitCostCents : existing.unitCostCents,
    };
    const action = isSame(existing, item) ? "unchanged" : "update";
    counts[action] += 1;
    return { ...row, item, action, existing };
  });
  return { ok: true, rows, ignoredColumns: file.ignoredColumns, counts };
}

/**
 * Imports a price list. All rows are saved or none are. Importing the same
 * file twice changes nothing the second time.
 *
 * @throws {DataError} `import_has_errors` when a row is wrong and `skipErrors` is false.
 */
export async function importPriceItems(
  tx: TenantTransaction,
  csv: string,
  options: { readonly skipErrors: boolean; readonly newId: () => string },
): Promise<ImportPlan> {
  await lockPriceList(tx);
  const plan = await planPriceImport(tx, csv);
  if (!plan.ok) return plan;
  if (plan.counts.error > 0 && !options.skipErrors) throw new DataError("import_has_errors");
  for (const row of plan.rows) {
    if (row.item === null) continue;
    if (row.action === "create") await insertPriceItem(tx, options.newId(), row.item);
    if (row.action === "update" && row.existing !== null) {
      await replacePriceItem(tx, row.existing.id, row.item);
    }
  }
  return plan;
}
