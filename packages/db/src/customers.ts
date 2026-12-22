import type { TenantId } from "@ai-quotes/domain";
import { z } from "zod";
import type { TenantDatabase } from "./database.ts";

const customerSchema = z.object({ id: z.uuid(), name: z.string() });
export type Customer = z.infer<typeof customerSchema>;

export async function listCustomers(db: TenantDatabase, tenantId: TenantId): Promise<Customer[]> {
  // No tenant filter on purpose: the row-level security policy is what scopes the result.
  const rows = await db.withTenant(tenantId, (tx) =>
    tx.query("SELECT id, name FROM customer ORDER BY name, id"),
  );
  return z.array(customerSchema).parse(rows);
}

export async function insertCustomer(
  db: TenantDatabase,
  tenantId: TenantId,
  customer: Customer,
): Promise<void> {
  await db.withTenant(tenantId, (tx) =>
    tx.query("INSERT INTO customer (tenant_id, id, name) VALUES ($1, $2, $3)", [
      tenantId,
      customer.id,
      customer.name,
    ]),
  );
}
