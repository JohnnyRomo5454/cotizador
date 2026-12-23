import { tenantIdSchema } from "@ai-quotes/domain";
import { afterAll, expect, it } from "vitest";
import { acceptQuote, changeQuote, createTenantDatabase, getQuote, migrate, openPglite } from "../src/index.ts";
import { migrations } from "../src/migrations.ts";
import { newId, NOW } from "./support.ts";

const TENANT = tenantIdSchema.parse("00000000-0000-4000-9000-000000000001");
const database = await openPglite();
afterAll(() => database.close());

/** What the app stored before customers could answer from a link. */
async function storeOldQuotes(): Promise<{ sent: string; accepted: string }> {
  const [customer, sent, accepted] = [newId(), newId(), newId()];
  await database.transaction(async (tx) => {
    await tx.query("CREATE TABLE schema_migration (id text PRIMARY KEY)");
    for (const { id, sql } of migrations.filter((each) => each.id < "0004")) {
      await tx.executeScript(sql);
      await tx.query("INSERT INTO schema_migration (id) VALUES ($1)", [id]);
    }
    await tx.query("SELECT set_config('app.tenant_id', $1, true)", [TENANT]);
    await tx.query(
      `INSERT INTO company (name, locale, time_zone, validity_days, taxes, next_quote_number)
       VALUES ('Old Company', 'es', 'America/Chicago', 30, '[]', 3)`,
    );
    await tx.query("INSERT INTO customer (id, name, address, notes, search_text) VALUES ($1, 'Ana', '1 Elm', '', 'ana')", [customer]);
    const parties = { companyName: "Old Company", customerName: "Ana", customerEmail: null, customerPhone: null, customerAddress: "1 Elm" };
    for (const [index, id] of [sent, accepted].entries()) {
      await tx.query(
        "INSERT INTO quote (id, number, status, current_version, created_at, updated_at) VALUES ($1, $2, $3, 1, $4, $4)",
        [id, index + 1, id === sent ? "sent" : "accepted", NOW.toISOString()],
      );
      await tx.query(
        `INSERT INTO quote_version (quote_id, version, customer_id, title, notes, private_notes, validity_days, taxes,
           total_cents, search_text)
         VALUES ($1, 1, $2, 'Job', '', '', 30, '[]', 2500, 'job')`,
        [id, customer],
      );
      await tx.query(
        `INSERT INTO quote_line (quote_id, version, id, position, description, unit, quantity_thousandths, unit_price_cents)
         VALUES ($1, 1, $2, 0, 'Work', 'each', 1000, 2500)`,
        [id, newId()],
      );
      await tx.query(
        "UPDATE quote_version SET sent_at = $2, valid_until = '2026-06-09', sent_parties = $3::jsonb WHERE quote_id = $1",
        [id, NOW.toISOString(), JSON.stringify(parties)],
      );
    }
    await tx.query("INSERT INTO acceptance (quote_id, version, signer_name, accepted_at) VALUES ($1, 1, 'Ana', $2)", [
      accepted,
      NOW.toISOString(),
    ]);
  });
  return { sent, accepted };
}

it("keeps working with what an earlier version of the app stored", async () => {
  const { sent, accepted } = await storeOldQuotes();
  await migrate(database);
  await migrate(database);
  const tenants = createTenantDatabase(database);
  const actor = { userId: null, now: NOW };

  const old = await tenants.withTenant(TENANT, (tx) => getQuote(tx, accepted));
  expect(old).toMatchObject({ locale: "es", fingerprint: null, acceptance: { signerName: "Ana", chosenLineIds: [], totalCents: null } });

  // One sent before can still be opened, accepted once, and is then recorded in full.
  const input = { version: 1, chosenLineIds: [], totalCents: 2_500, signerName: "Ana", signature: null };
  await tenants.withTenant(TENANT, (tx) => changeQuote(tx, sent, { type: "view", version: 1 }, actor));
  const first = await tenants.withTenant(TENANT, (tx) => acceptQuote(tx, sent, input, actor));
  const again = await tenants.withTenant(TENANT, (tx) => acceptQuote(tx, sent, input, actor));
  expect([first.isNew, again.isNew]).toEqual([true, false]);
  expect(first.quote).toMatchObject({ status: "accepted", acceptance: { totalCents: 2_500 } });
  expect(first.quote.acceptance?.fingerprint).toMatch(/^[0-9a-f]{64}$/);
  await expect(tenants.withTenant(TENANT, (tx) => changeQuote(tx, sent, { type: "revise", version: 1 }, actor))).rejects.toThrow();
});
