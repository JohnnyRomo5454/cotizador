import type { Database } from "./database.ts";
import { z } from "zod";

/** Role used for all request traffic. It owns nothing and cannot log in. */
export const APP_ROLE = "ai_quotes_app";

interface Migration {
  readonly id: string;
  readonly sql: string;
}

const migrations: readonly Migration[] = [
  {
    id: "0001_customer",
    sql: `
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${APP_ROLE}') THEN
          CREATE ROLE ${APP_ROLE} NOLOGIN NOBYPASSRLS;
        END IF;
      END $$;

      CREATE TABLE customer (
        tenant_id uuid NOT NULL,
        id uuid NOT NULL,
        name text NOT NULL CHECK (name <> ''),
        PRIMARY KEY (tenant_id, id)
      );
      ALTER TABLE customer ENABLE ROW LEVEL SECURITY;
      ALTER TABLE customer FORCE ROW LEVEL SECURITY;
      -- Without a tenant the setting is empty, the comparison is null and no row matches.
      CREATE POLICY tenant_isolation ON customer
        USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
        WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
      GRANT SELECT, INSERT, UPDATE, DELETE ON customer TO ${APP_ROLE};
    `,
  },
];

const appliedRowsSchema = z.array(z.object({ id: z.string() }));

/** Applies pending migrations in order. Safe to run on every start. */
export async function migrate(database: Database): Promise<void> {
  await database.executeScript(
    "CREATE TABLE IF NOT EXISTS schema_migration (id text PRIMARY KEY)",
  );
  const rows = await database.transaction((tx) => tx.query("SELECT id FROM schema_migration"));
  const applied = new Set(appliedRowsSchema.parse(rows).map((row) => row.id));
  for (const migration of migrations) {
    if (applied.has(migration.id)) continue;
    await database.executeScript(
      `${migration.sql}\nINSERT INTO schema_migration (id) VALUES ('${migration.id}');`,
    );
  }
}
