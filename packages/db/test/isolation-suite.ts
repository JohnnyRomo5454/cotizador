import type { TenantId } from "@ai-quotes/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  acceptQuote,
  addAttachment,
  askQuestion,
  changeQuote,
  createPublicLink,
  createSession,
  createTenantDatabase,
  getQuote,
  listTenantIds,
  migrate,
  queueMail,
  saveDraft,
  startAiCall,
  type Database,
  type TenantDatabase,
} from "../src/index.ts";
import { draftOf, listLine, newId, NO_LIMITS, NOW, setUpCompany, startQuote, type TestCompany } from "./support.ts";

const TABLES = [
  "acceptance", "ai_call", "attachment", "company", "customer", "event", "mail", "price_item", "public_link",
  "question", "quote", "quote_line", "quote_version", "session", "user",
];

/** Puts at least one row in every table. */
async function fillEveryTable(company: TestCompany): Promise<string> {
  const quote = await startQuote(company);
  await company.run(async (tx) => {
    await saveDraft(tx, quote.id, 1, draftOf(quote, { lines: [listLine(company)] }), company.actor);
    await createSession(tx, { tokenHash: "same", userId: company.userId, expiresAt: new Date(NOW.getTime() + 1) }, NOW);
    await addAttachment(tx, {
      id: newId(), quoteId: quote.id, fileName: "f", contentType: "t", byteSize: 1, storageKey: "k", createdAt: NOW,
    });
    await startAiCall(tx, { id: newId(), quoteId: quote.id, userId: company.userId, model: "m", reserveMicros: 1, now: NOW }, NO_LIMITS);
    await changeQuote(tx, quote.id, { type: "send", version: 1 }, company.actor);
    await createPublicLink(tx, { id: newId(), quoteId: quote.id, version: 1, tokenHash: "same", createdAt: NOW, expiresAt: NOW });
    await askQuestion(tx, { id: newId(), quoteId: quote.id, version: 1, text: "When?" }, NOW);
    await queueMail(tx, { id: newId(), quoteId: quote.id, version: 1, kind: "quote", questionId: null, recipient: "a@example.test", dueOn: "2026-05-10" }, NOW);
    await acceptQuote(tx, quote.id, { version: 1, chosenLineIds: [], totalCents: 2_750, signerName: "S", signature: null }, company.actor);
  });
  return quote.id;
}

/** Every table must keep companies apart by itself, whatever the application code does. */
export function isolationSuite(engine: string, openDatabase: () => Promise<Database>): void {
  describe(`company isolation on ${engine}`, () => {
    let database: Database;
    let db: TenantDatabase;
    let mine: TestCompany;
    let theirs: TestCompany;
    let theirQuoteId: string;
    beforeAll(async () => {
      database = await openDatabase();
      await migrate(database);
      db = createTenantDatabase(database);
      mine = await setUpCompany(db);
      theirs = await setUpCompany(db);
      await fillEveryTable(mine);
      theirQuoteId = await fillEveryTable(theirs);
    });
    afterAll(() => database.close());

    const tenantsIn = async (company: TestCompany, table: string) =>
      z
        .array(z.object({ tenant_id: z.string() }))
        .parse(await company.run((tx) => tx.query(`SELECT DISTINCT tenant_id FROM "${table}"`)))
        .map((row) => row.tenant_id);

    it("covers every table, and all of them force row-level security", async () => {
      const rows = await database.transaction((tx) =>
        tx.query(
          `SELECT relname AS name, relrowsecurity AND relforcerowsecurity AS protected
           FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
             AND relname <> 'schema_migration' ORDER BY relname`,
        ),
      );
      expect(rows).toEqual(TABLES.map((name) => ({ name, protected: true })));
    });

    describe.each(TABLES)("table %s", (table) => {
      it("shows only the company's own rows", async () => {
        expect(await tenantsIn(mine, table)).toEqual([mine.tenantId]);
        expect(await tenantsIn(theirs, table)).toEqual([theirs.tenantId]);
      });

      it("shows nothing without a company", async () => {
        const rows = await database.transaction(async (tx) => {
          await tx.query("SET LOCAL ROLE ai_quotes_app");
          return tx.query(`SELECT * FROM "${table}"`);
        });
        expect(rows).toEqual([]);
      });

      it.each([
        `UPDATE "${table}" SET tenant_id = tenant_id WHERE tenant_id = $1 RETURNING tenant_id`,
        `DELETE FROM "${table}" WHERE tenant_id = $1 RETURNING tenant_id`,
      ])("does not touch another company's rows: %s", async (sql) => {
        // Either no row is visible, or the role may not run the statement at all.
        const touched = await mine
          .run((tx) => tx.query(sql, [theirs.tenantId]))
          .catch((error: unknown) => {
            expect(error).toMatchObject({ message: expect.stringContaining("permission denied") as string });
            return [];
          });
        expect(touched).toEqual([]);
        expect(await tenantsIn(theirs, table)).toEqual([theirs.tenantId]);
      });

      it("refuses a new row in another company's name", async () => {
        const insert = mine.run((tx) =>
          tx.query(
            `INSERT INTO "${table}" OVERRIDING SYSTEM VALUE
             SELECT (jsonb_populate_record(own, jsonb_build_object('tenant_id', $1::text))).*
             FROM "${table}" own LIMIT 1`,
            [theirs.tenantId],
          ),
        );
        await expect(insert).rejects.toThrow(/row-level security policy|cannot be changed|does not match/);
      });
    });

    it("cannot point at another company's records", async () => {
      const quote = await startQuote(mine);
      const save = (overrides: Parameters<typeof draftOf>[1]) =>
        mine.run((tx) => saveDraft(tx, quote.id, 1, draftOf(quote, overrides), mine.actor));
      await expect(save({ customerId: theirs.customerId })).rejects.toMatchObject({ code: "not_found" });
      await expect(save({ lines: [listLine(theirs)] })).rejects.toMatchObject({ code: "not_found" });
      await expect(
        mine.run((tx) =>
          tx.query("UPDATE quote_version SET customer_id = $1 WHERE quote_id = $2", [theirs.customerId, quote.id]),
        ),
      ).rejects.toThrow("foreign key");
      await expect(mine.run((tx) => getQuote(tx, theirQuoteId))).rejects.toMatchObject({ code: "not_found" });
    });

    it("cannot rewrite history or acceptances", async () => {
      for (const sql of [
        "UPDATE event SET type = 'x'",
        "DELETE FROM event",
        "UPDATE acceptance SET signer_name = 'x'",
        "DELETE FROM acceptance",
      ]) {
        await expect(mine.run((tx) => tx.query(sql))).rejects.toThrow("permission denied");
      }
    });

    it("lists companies for scheduled work, which a request cannot do", async () => {
      expect((await listTenantIds(database)).sort()).toEqual([mine.tenantId, theirs.tenantId].sort());
      expect(await tenantsIn(mine, "company")).toEqual([mine.tenantId]);
    });

    it("does nothing without a valid company id", async () => {
      let ran = false;
      const attempt = db.withTenant("" as TenantId, () => {
        ran = true;
        return Promise.resolve();
      });
      await expect(attempt).rejects.toThrow();
      expect(ran).toBe(false);
    });

    it("leaves nothing behind after a failure", async () => {
      await expect(mine.run(() => Promise.reject(new Error("stop")))).rejects.toThrow("stop");
      const rows = await database.transaction((tx) =>
        tx.query(
          "SELECT current_user = session_user AS restored, current_setting('app.tenant_id', true) AS tenant",
        ),
      );
      expect(rows).toEqual([{ restored: true, tenant: expect.toBeOneOf(["", null]) as unknown }]);
    });
  });
}
