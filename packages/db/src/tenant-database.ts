import { tenantIdSchema } from "@ai-quotes/domain";
import type { Database, TenantDatabase } from "./database.ts";
import { APP_ROLE } from "./migrations.ts";

/**
 * Wraps a database so that every statement runs inside a transaction that has
 * dropped to a role without RLS bypass and is pinned to one company.
 *
 * PostgreSQL superusers always bypass row-level security, and PGlite connects
 * as one, so switching role is what makes the policies apply.
 * https://www.postgresql.org/docs/current/ddl-rowsecurity.html
 */
export function createTenantDatabase(database: Database): TenantDatabase {
  return {
    withTenant: async (tenantId, work) => {
      const id = tenantIdSchema.parse(tenantId);
      return database.transaction(async (tx) => {
        await tx.query(`SET LOCAL ROLE ${APP_ROLE}`);
        await tx.query("SELECT set_config('app.tenant_id', $1, true)", [id]);
        return work({ tenantId: id, query: (sql, params) => tx.query(sql, params) });
      });
    },
  };
}
