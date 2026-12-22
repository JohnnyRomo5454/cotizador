import { customerInputSchema, searchKey, type CustomerInput } from "@ai-quotes/domain";
import { z } from "zod";
import type { TenantTransaction } from "./database.ts";
import { DataError } from "./errors.ts";
import { integerColumn, matchesAllWords, parseRow, parseRows, type Page, type PageRequest } from "./rows.ts";

const customerSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string(),
  notes: z.string(),
  archived: z.boolean(),
  revision: integerColumn,
});
export type Customer = z.infer<typeof customerSchema>;

const COLUMNS = "id, name, email, phone, address, notes, archived, revision";

function values(input: CustomerInput): unknown[] {
  const searchText = [input.name, input.email, input.phone, input.address]
    .map((text) => searchKey(text ?? ""))
    .join(" ");
  return [input.name, input.email, input.phone, input.address, input.notes, searchText];
}

export async function createCustomer(
  tx: TenantTransaction,
  id: string,
  input: CustomerInput,
): Promise<Customer> {
  const rows = await tx.query(
    `INSERT INTO customer (name, email, phone, address, notes, search_text, id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLUMNS}`,
    [...values(customerInputSchema.parse(input)), id],
  );
  return parseRow(customerSchema, rows);
}

export async function getCustomer(tx: TenantTransaction, id: string): Promise<Customer> {
  return parseRow(customerSchema, await tx.query(`SELECT ${COLUMNS} FROM customer WHERE id = $1`, [id]));
}

export async function updateCustomer(
  tx: TenantTransaction,
  id: string,
  revision: number,
  input: CustomerInput,
): Promise<Customer> {
  const rows = await tx.query(
    `UPDATE customer SET name = $1, email = $2, phone = $3, address = $4, notes = $5,
       search_text = $6, revision = revision + 1
     WHERE id = $7 AND revision = $8 RETURNING ${COLUMNS}`,
    [...values(customerInputSchema.parse(input)), id, revision],
  );
  return updatedCustomer(tx, id, rows);
}

export async function setCustomerArchived(
  tx: TenantTransaction,
  id: string,
  revision: number,
  archived: boolean,
): Promise<Customer> {
  const rows = await tx.query(
    `UPDATE customer SET archived = $1, revision = revision + 1
     WHERE id = $2 AND revision = $3 RETURNING ${COLUMNS}`,
    [archived, id, revision],
  );
  return updatedCustomer(tx, id, rows);
}

async function updatedCustomer(tx: TenantTransaction, id: string, rows: unknown[]): Promise<Customer> {
  if (rows.length === 0) {
    await getCustomer(tx, id);
    throw new DataError("changed_by_someone_else");
  }
  return parseRow(customerSchema, rows);
}

export interface CustomerFilter {
  readonly search: string;
  readonly archived: boolean;
}

export async function listCustomers(
  tx: TenantTransaction,
  filter: CustomerFilter,
  page: PageRequest,
): Promise<Page<Customer>> {
  const where = `archived = $1 AND ${matchesAllWords("$2")}`;
  const params = [filter.archived, searchKey(filter.search)];
  const items = await tx.query(
    `SELECT ${COLUMNS} FROM customer WHERE ${where} ORDER BY search_text, id LIMIT $3 OFFSET $4`,
    [...params, page.limit, page.offset],
  );
  const count = await tx.query(`SELECT count(*) AS total FROM customer WHERE ${where}`, params);
  return {
    items: parseRows(customerSchema, items),
    total: parseRow(z.object({ total: integerColumn }), count).total,
  };
}
