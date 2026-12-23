/**
 * Leaves in this browser the data another version of the demo would have left,
 * so the browser tests can see what the app does with it.
 */
import { createTenantDatabase, DEMO_TENANT_ID, migrate, migrations, openPglite } from "@ai-quotes/db";

const NAME = "idb://ai-quotes-demo";

/** What a version from before customers could answer stored: a company with its owner and one customer. */
export async function prepareOlder(): Promise<void> {
  const database = await openPglite(NAME);
  await database.transaction(async (tx) => {
    await tx.query("CREATE TABLE schema_migration (id text PRIMARY KEY)");
    for (const { id, sql } of migrations.filter((each) => each.id < "0004")) {
      await tx.executeScript(sql);
      await tx.query("INSERT INTO schema_migration (id) VALUES ($1)", [id]);
    }
  });
  await createTenantDatabase(database).withTenant(DEMO_TENANT_ID, async (tx) => {
    await tx.query(
      `INSERT INTO company (name, locale, time_zone, validity_days, taxes)
       VALUES ('Maple Harbor Renovations', 'en', 'America/Chicago', 30, '[]')`,
    );
    await tx.query(`INSERT INTO "user" (id, name, role) VALUES ($1, 'Riley', 'owner')`, [crypto.randomUUID()]);
    await tx.query(
      `INSERT INTO customer (id, name, address, notes, search_text)
       VALUES ($1, 'Kept From Before', '', '', 'kept from before')`,
      [crypto.randomUUID()],
    );
  });
  await database.close();
}

/** What a later version would leave: a change to the database that this one does not know. */
export async function prepareNewer(): Promise<void> {
  const database = await openPglite(NAME);
  await migrate(database);
  await database.transaction((tx) => tx.query("INSERT INTO schema_migration (id) VALUES ('9999_from_the_future')"));
  await database.close();
}
