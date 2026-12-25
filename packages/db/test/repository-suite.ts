import type { QuoteEventType } from "@ai-quotes/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addAttachment,
  changeQuote,
  createPriceItem,
  createPublicLink,
  createSession,
  createTenantDatabase,
  deactivateUser,
  deleteSession,
  duplicateQuote,
  findOpenPublicLink,
  findSessionUser,
  getCompany,
  getCustomer,
  getPriceItem,
  getQuote,
  importPriceItems,
  listAttachments,
  listCustomers,
  listHistory,
  listPriceItems,
  listQuotes,
  migrate,
  planPriceImport,
  removeAttachment,
  revokePublicLinks,
  saveDraft,
  setCustomerArchived,
  setPriceItemArchived,
  updateCompany,
  updateCustomer,
  updatePriceItem,
  createCustomer,
  createQuote,
  type Database,
  type TenantDatabase,
} from "../src/index.ts";
import {
  accept,
  COMPANY,
  draftOf,
  listLine,
  newId,
  NOW,
  priceItem,
  setUpCompany,
  startQuote,
  type TestCompany,
} from "./support.ts";

const PAGE = { limit: 50, offset: 0 };
const DAY = 86_400_000;

/** The behavior every database must have. Run it against each supported engine. */
export function repositorySuite(engine: string, openDatabase: () => Promise<Database>): void {
  describe(`repositories on ${engine}`, () => {
    let database: Database;
    let db: TenantDatabase;
    beforeAll(async () => {
      database = await openDatabase();
      await migrate(database);
      db = createTenantDatabase(database);
    });
    afterAll(() => database.close());

    /** A quote with one line of $25 plus 10 % tax. */
    async function readyQuote(company: TestCompany) {
      const quote = await startQuote(company);
      return company.run((tx) =>
        saveDraft(tx, quote.id, quote.revision, draftOf(quote, { lines: [listLine(company)] }), company.actor),
      );
    }
    const change = (company: TestCompany, id: string, type: Exclude<QuoteEventType, "accept">, version = 1, now = NOW) =>
      company.run((tx) => changeQuote(tx, id, { type, version }, { ...company.actor, now }));

    describe("migrate", () => {
      it("can run again, even twice at once", async () => {
        const company = await setUpCompany(db);
        await Promise.all([migrate(database), migrate(database)]);
        expect((await company.run(getCompany)).name).toBe(COMPANY.name);
      });
    });

    describe("company and sessions", () => {
      it("saves settings and refuses a save based on old ones", async () => {
        const company = await setUpCompany(db);
        const next = { ...COMPANY, name: "Renamed", deposit: { kind: "fixed", amountCents: 5 } } as const;
        expect(await company.run((tx) => updateCompany(tx, 1, next))).toEqual({ ...next, revision: 2, logo: null, hasQuotes: false });
        await expect(company.run((tx) => updateCompany(tx, 1, COMPANY))).rejects.toMatchObject({
          code: "changed_by_someone_else",
        });
      });

      it("changes the currency only before the first quote, and reads prices in it", async () => {
        const company = await setUpCompany(db);
        const canadian = { ...COMPANY, currency: "CAD" } as const;
        expect(await company.run((tx) => updateCompany(tx, 1, canadian))).toMatchObject({ currency: "CAD", hasQuotes: false });
        const csv = "name,unit,price\nSand,sq ft,CA$3.50\nWax,sq ft,US$3.50";
        expect(await company.run((tx) => planPriceImport(tx, csv))).toMatchObject({ counts: { create: 1, error: 1 } });

        await startQuote(company);
        await expect(company.run((tx) => updateCompany(tx, 2, COMPANY))).rejects.toMatchObject({ code: "currency_in_use" });
        await expect(company.run((tx) => updateCompany(tx, 1, COMPANY))).rejects.toMatchObject({ code: "changed_by_someone_else" });
        const renamed = await company.run((tx) => updateCompany(tx, 2, { ...canadian, name: "Renamed" }));
        expect(renamed).toMatchObject({ name: "Renamed", currency: "CAD", hasQuotes: true });
      });

      it("never has a quote in one currency and the company in another, even at the same moment", async () => {
        for (let round = 0; round < 5; round += 1) {
          const company = await setUpCompany(db);
          const [changed, started] = await Promise.allSettled([
            company.run((tx) => updateCompany(tx, 1, { ...COMPANY, currency: "EUR" })),
            readyQuote(company),
          ]);
          if (started.status === "rejected") throw started.reason;
          const sent = await change(company, started.value.id, "send");
          expect(sent.sentParties?.currency).toBe(changed.status === "fulfilled" ? "EUR" : "USD");
          expect((await company.run(getCompany)).currency).toBe(sent.sentParties?.currency);
        }
      });

      it("finds a session until it expires, is closed or its user leaves", async () => {
        const company = await setUpCompany(db);
        const expiresAt = new Date(NOW.getTime() + 1_000);
        const open = (tokenHash: string) =>
          company.run((tx) => createSession(tx, { tokenHash, userId: company.userId, expiresAt }, NOW));
        const find = (tokenHash: string, now = NOW) =>
          company.run((tx) => findSessionUser(tx, tokenHash, now));
        await open("a");
        await open("b");
        expect(await find("a")).toEqual({ id: company.userId, name: "Owner", role: "owner" });
        expect(await find("unknown")).toBeNull();
        expect(await find("a", expiresAt)).toBeNull();
        await company.run((tx) => deleteSession(tx, "a"));
        expect(await find("a")).toBeNull();
        expect(await find("b")).not.toBeNull();
        await company.run((tx) => deactivateUser(tx, company.userId));
        expect(await find("b")).toBeNull();
      });
    });

    describe("customers", () => {
      it("edits, and refuses the second of two edits made from the same copy", async () => {
        const company = await setUpCompany(db);
        const input = { name: "José", email: null, phone: null, address: "", notes: "" };
        const edits = await Promise.allSettled(
          ["José A", "José B"].map((name) =>
            company.run((tx) => updateCustomer(tx, company.customerId, 1, { ...input, name })),
          ),
        );
        expect(edits.map((edit) => edit.status).sort()).toEqual(["fulfilled", "rejected"]);
        const saved = await company.run((tx) => getCustomer(tx, company.customerId));
        expect(saved.revision).toBe(2);
        await expect(
          company.run((tx) => updateCustomer(tx, newId(), 1, input)),
        ).rejects.toMatchObject({ code: "not_found" });
      });

      it("searches by every word, without accents, and treats % and _ as text", async () => {
        const company = await setUpCompany(db);
        for (const name of ["Íñigo Peña", "100% Clean", "A_B"]) {
          await company.run((tx) =>
            createCustomer(tx, newId(), { name, email: null, phone: null, address: "", notes: "" }),
          );
        }
        const search = async (text: string) =>
          (await company.run((tx) => listCustomers(tx, { search: text, archived: false }, PAGE))).items.map(
            (customer) => customer.name,
          );
        expect(await search("pena INIGO")).toEqual(["Íñigo Peña"]);
        expect(await search("%")).toEqual(["100% Clean"]);
        expect(await search("_")).toEqual(["A_B"]);
        expect(await search("555-0100")).toEqual(["Ana Tester"]);
        expect(await search("ana pena")).toEqual([]);
        expect(await search("  ")).toHaveLength(4);
      });

      it("pages and counts", async () => {
        const company = await setUpCompany(db);
        for (const name of ["B", "C"]) {
          await company.run((tx) =>
            createCustomer(tx, newId(), { name, email: null, phone: null, address: "", notes: "" }),
          );
        }
        const page = await company.run((tx) =>
          listCustomers(tx, { search: "", archived: false }, { limit: 1, offset: 1 }),
        );
        expect([page.items.map((customer) => customer.name), page.total]).toEqual([["B"], 3]);
      });

      it("archives and restores, and starts no quote for an archived customer", async () => {
        const company = await setUpCompany(db);
        const quote = await startQuote(company);
        await company.run((tx) => setCustomerArchived(tx, company.customerId, 1, true));
        await expect(startQuote(company)).rejects.toMatchObject({ code: "customer_archived" });
        expect((await company.run((tx) => getQuote(tx, quote.id))).customerId).toBe(company.customerId);
        await company.run((tx) => setCustomerArchived(tx, company.customerId, 2, false));
        await expect(startQuote(company)).resolves.toMatchObject({ number: 2 });
      });
    });

    describe("price list", () => {
      it("refuses a duplicate name with the same unit, also when two arrive at once", async () => {
        const company = await setUpCompany(db);
        const create = (name: string, unit: "each" | "hour") =>
          company.run((tx) => createPriceItem(tx, newId(), priceItem({ name, unit })));
        const results = await Promise.allSettled([create("Baño", "each"), create(" BAÑO ", "each")]);
        expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
        await expect(create("Baño", "hour")).resolves.toBeDefined();
        await expect(create("Bano", "each")).resolves.toBeDefined();
      });

      it("lets an archived name be used again, and then refuses to restore the old one", async () => {
        const company = await setUpCompany(db);
        await company.run((tx) => setPriceItemArchived(tx, company.itemId, 1, true));
        await company.run((tx) => createPriceItem(tx, newId(), priceItem()));
        await expect(
          company.run((tx) => setPriceItemArchived(tx, company.itemId, 2, false)),
        ).rejects.toMatchObject({ code: "duplicate_price_item" });
      });

      it("refuses an edit based on an old copy", async () => {
        const company = await setUpCompany(db);
        const edit = (unitPriceCents: number) =>
          company.run((tx) => updatePriceItem(tx, company.itemId, 1, priceItem({ unitPriceCents })));
        await edit(300);
        await expect(edit(400)).rejects.toMatchObject({ code: "changed_by_someone_else" });
        expect((await company.run((tx) => getPriceItem(tx, company.itemId))).unitPriceCents).toBe(300);
      });

      it("imports new and changed rows, and changes nothing the second time", async () => {
        const company = await setUpCompany(db);
        const csv = "name,unit,price\npaint WALL,sqft,3.00\nInstalación,ea,10";
        const run = () => company.run((tx) => importPriceItems(tx, csv, { skipErrors: false, newId }));
        expect(await run()).toMatchObject({ counts: { create: 1, update: 1, unchanged: 0, error: 0 } });
        expect(await run()).toMatchObject({ counts: { create: 0, update: 0, unchanged: 2, error: 0 } });
        // The file has no cost or category column, so what was there stays.
        expect(await company.run((tx) => getPriceItem(tx, company.itemId))).toMatchObject({
          name: "paint WALL",
          unitPriceCents: 300,
          unitCostCents: 100,
          category: "Painting",
          revision: 2,
        });
      });

      it("saves nothing when a row is wrong, unless told to skip it", async () => {
        const company = await setUpCompany(db);
        const csv = "name,unit,price\nGood,ea,1\nBad,ea,x";
        const count = async () =>
          (await company.run((tx) => listPriceItems(tx, { search: "", archived: false }, PAGE))).total;
        await expect(
          company.run((tx) => importPriceItems(tx, csv, { skipErrors: false, newId })),
        ).rejects.toMatchObject({ code: "import_has_errors" });
        expect(await count()).toBe(1);
        expect(await company.run((tx) => planPriceImport(tx, csv))).toMatchObject({
          counts: { create: 1, error: 1 },
        });
        expect(await count()).toBe(1);
        await company.run((tx) => importPriceItems(tx, csv, { skipErrors: true, newId }));
        expect(await count()).toBe(2);
      });
    });

    describe("quotes", () => {
      it("numbers quotes per company without gaps or repeats when many arrive at once", async () => {
        const [company, other] = [await setUpCompany(db), await setUpCompany(db)];
        const quotes = await Promise.all(Array.from({ length: 12 }, () => startQuote(company)));
        expect(quotes.map((quote) => quote.number).sort((a, b) => a - b)).toEqual(
          Array.from({ length: 12 }, (_, index) => index + 1),
        );
        expect((await startQuote(other)).number).toBe(1);
      });

      it("does not use up a number when creating fails", async () => {
        const company = await setUpCompany(db);
        await expect(
          company.run(async (tx) => {
            const input = { customerId: company.customerId, title: "Job" };
            await createQuote(tx, newId(), input, company.actor);
            throw new Error("stop");
          }),
        ).rejects.toThrow("stop");
        expect((await startQuote(company)).number).toBe(1);
      });

      it("starts from the company settings", async () => {
        const quote = await startQuote(await setUpCompany(db));
        expect(quote).toMatchObject({ status: "draft", version: 1, validityDays: 30, taxes: COMPANY.taxes });
        expect(quote.totals.issues).toEqual([{ code: "no_lines" }]);
      });

      it("takes price and cost from the list and keeps them when the list changes", async () => {
        const company = await setUpCompany(db);
        const quote = await readyQuote(company);
        expect(quote.lines[0]).toMatchObject({ unitPriceCents: 250, unitCostCents: 100 });
        expect(quote.totals.totalCents).toBe(2_750);
        await company.run((tx) =>
          updatePriceItem(tx, company.itemId, 1, priceItem({ unitPriceCents: 999, unitCostCents: 500 })),
        );
        expect(await company.run((tx) => getQuote(tx, quote.id))).toEqual(quote);

        // Saving again without sending a price keeps the old one; only a new line reads the list.
        const [line] = quote.lines;
        const lines = [listLine(company, line?.id), listLine(company)];
        const saved = await company.run((tx) =>
          saveDraft(tx, quote.id, quote.revision, draftOf(quote, { lines }), company.actor),
        );
        expect(saved.lines.map((each) => [each.unitPriceCents, each.unitCostCents])).toEqual([
          [250, 100],
          [999, 500],
        ]);
      });

      it("does not reuse a price in another unit", async () => {
        const company = await setUpCompany(db);
        const quote = await readyQuote(company);
        const lines = [
          { ...listLine(company, quote.lines[0]?.id), unit: "hour" as const },
          { ...listLine(company), unit: "sq_m" as const },
          { ...listLine(company), unit: "each" as const, unitPriceCents: 700 },
        ];
        const saved = await company.run((tx) =>
          saveDraft(tx, quote.id, quote.revision, draftOf(quote, { lines }), company.actor),
        );
        expect(saved.lines.map((line) => [line.unitPriceCents, line.unitCostCents])).toEqual([
          [null, null],
          [null, null],
          [700, null],
        ]);
      });

      it("keeps lines in order, the largest amounts exact and a missing price missing", async () => {
        const company = await setUpCompany(db);
        const quote = await startQuote(company);
        const custom = { priceItemId: null, unit: "each" as const, quantityThousandths: 1_000 };
        const lines = [
          { ...custom, id: newId(), description: "Z", unitPriceCents: Number.MAX_SAFE_INTEGER },
          { ...custom, id: newId(), description: "A", unitPriceCents: null },
          { ...custom, id: newId(), description: "M", unitPriceCents: 0 },
        ];
        const saved = await company.run((tx) =>
          saveDraft(tx, quote.id, 1, draftOf(quote, { lines, taxes: [] }), company.actor),
        );
        expect(saved.lines.map((line) => [line.description, line.unitPriceCents])).toEqual([
          ["Z", Number.MAX_SAFE_INTEGER],
          ["A", null],
          ["M", 0],
        ]);
      });

      it("saves only one of two edits made from the same copy", async () => {
        const company = await setUpCompany(db);
        const quote = await startQuote(company);
        const save = (title: string) =>
          company.run((tx) => saveDraft(tx, quote.id, quote.revision, draftOf(quote, { title }), company.actor));
        const results = await Promise.allSettled([save("One"), save("Two")]);
        const failed = results.filter((result) => result.status === "rejected");
        expect(failed).toHaveLength(1);
        expect(failed[0]?.reason).toMatchObject({ code: "changed_by_someone_else" });
      });

      it("refuses an archived price item in a new line but keeps existing lines", async () => {
        const company = await setUpCompany(db);
        const quote = await readyQuote(company);
        await company.run((tx) => setPriceItemArchived(tx, company.itemId, 1, true));
        const saved = await company.run((tx) =>
          saveDraft(tx, quote.id, quote.revision, draftOf(quote), company.actor),
        );
        await expect(
          company.run((tx) =>
            saveDraft(tx, quote.id, saved.revision, draftOf(saved, { lines: [listLine(company)] }), company.actor),
          ),
        ).rejects.toMatchObject({ code: "price_item_archived" });
      });

      it("does not send a quote with a line without price", async () => {
        const company = await setUpCompany(db);
        const quote = await startQuote(company);
        const lines = [{ ...listLine(company), unitPriceCents: null }];
        await company.run((tx) => saveDraft(tx, quote.id, 1, draftOf(quote, { lines }), company.actor));
        await expect(change(company, quote.id, "send")).rejects.toMatchObject({ reason: "has_issues" });
      });

      it("sends, views and accepts once even when each arrives twice", async () => {
        const company = await setUpCompany(db);
        const { id } = await readyQuote(company);
        for (const type of ["send", "view"] as const) {
          const [first, second] = await Promise.all([change(company, id, type), change(company, id, type)]);
          expect(second).toEqual(first);
        }
        const [once, again] = await Promise.all([accept(company, id), accept(company, id)]);
        // Which of the two arrives first is up to the database; only one counts.
        expect([once.isNew, again.isNew].sort()).toEqual([false, true]);
        expect(again.quote).toEqual(once.quote);
        const quote = await company.run((tx) => getQuote(tx, id));
        expect(quote).toMatchObject({ status: "accepted", validUntil: "2026-06-09" });
        const history = await company.run((tx) => listHistory(tx, id));
        expect(history.map((entry) => entry.type)).toEqual(["created", "sent", "viewed", "accepted"]);
        expect(history[0]).toEqual({ version: 1, type: "created", userName: "Owner", note: null, occurredAt: NOW });
        await expect(change(company, id, "decline")).rejects.toMatchObject({ reason: "not_allowed" });
      });

      it("lets only one of a simultaneous accept and decline win", async () => {
        const company = await setUpCompany(db);
        const { id } = await readyQuote(company);
        await change(company, id, "send");
        await change(company, id, "view");
        const results = await Promise.allSettled([accept(company, id), change(company, id, "decline")]);
        expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
      });

      it("uses the company's calendar for the last valid day", async () => {
        const company = await setUpCompany(db);
        const { id } = await readyQuote(company);
        // 11 pm on May 10 in New York is already May 11 in UTC.
        const sent = await change(company, id, "send", 1, new Date("2026-05-11T03:00:00Z"));
        expect(sent.validUntil).toBe("2026-06-09");
        await expect(
          change(company, id, "view", 1, new Date("2026-06-10T04:00:00Z")),
        ).rejects.toMatchObject({ reason: "past_validity" });
        await expect(change(company, id, "view", 1, new Date("2026-06-10T03:59:59Z"))).resolves.toBeDefined();
      });

      it("freezes what was sent, including the customer's details", async () => {
        const company = await setUpCompany(db);
        const { id } = await readyQuote(company);
        const sent = await change(company, id, "send");
        await expect(
          company.run((tx) => saveDraft(tx, id, sent.revision, draftOf(sent), company.actor)),
        ).rejects.toMatchObject({ code: "quote_not_editable" });
        await company.run((tx) =>
          updateCustomer(tx, company.customerId, 1, {
            name: "Someone Else",
            email: null,
            phone: null,
            address: "",
            notes: "",
          }),
        );
        expect((await company.run((tx) => getQuote(tx, id))).sentParties?.customerName).toBe("Ana Tester");
        const list = await company.run((tx) =>
          listQuotes(tx, { search: "", status: null, customerId: null }, PAGE),
        );
        expect(list.items[0]?.customerName).toBe("Ana Tester");
      });

      it.each([
        "UPDATE quote_version SET title = 'changed'",
        "UPDATE quote_line SET unit_price_cents = 1",
        "DELETE FROM quote_line",
        `INSERT INTO quote_line (quote_id, version, id, position, description, unit, quantity_thousandths)
         SELECT quote_id, version, gen_random_uuid(), 9, 'x', 'each', 1 FROM quote_version`,
      ])("refuses in the database itself to change a sent version: %s", async (sql) => {
        const company = await setUpCompany(db);
        const { id } = await readyQuote(company);
        await change(company, id, "send");
        await expect(company.run((tx) => tx.query(sql))).rejects.toThrow("cannot be changed");
      });

      it("revises into a new version and leaves the old one as it was", async () => {
        const company = await setUpCompany(db);
        const { id } = await readyQuote(company);
        const first = await change(company, id, "send");
        const revised = await change(company, id, "revise");
        expect(revised).toMatchObject({ status: "draft", version: 2, sentAt: null, validUntil: null });
        expect(revised.lines).toEqual(first.lines);
        await company.run((tx) =>
          saveDraft(tx, id, revised.revision, draftOf(revised, { title: "New", lines: [] }), company.actor),
        );
        expect(await company.run((tx) => getQuote(tx, id, 1))).toMatchObject({
          title: "Job",
          version: 1,
          lines: first.lines,
          sentAt: NOW,
        });
        // A late retry about version 1 must not send version 2.
        await expect(change(company, id, "send", 1)).rejects.toMatchObject({ reason: "stale_version" });
        await expect(change(company, id, "revise", 1)).rejects.toMatchObject({ reason: "stale_version" });
      });

      it("duplicates with a new number, new line ids and the same prices", async () => {
        const company = await setUpCompany(db);
        const source = await change(company, (await readyQuote(company)).id, "send");
        await company.run((tx) =>
          updatePriceItem(tx, company.itemId, 1, priceItem({ unitPriceCents: 999 })),
        );
        const copy = await company.run((tx) =>
          duplicateQuote(tx, source.id, { id: newId(), newLineId: newId }, company.actor),
        );
        expect(copy).toMatchObject({ number: 2, status: "draft", version: 1, sentAt: null });
        expect(copy.totals.totalCents).toBe(source.totals.totalCents);
        expect(copy.lines[0]?.id).not.toBe(source.lines[0]?.id);
        const history = await company.run((tx) => listHistory(tx, copy.id));
        expect(history.map((entry) => entry.type)).toEqual(["duplicated"]);
      });

      it("filters by status, customer, number and words", async () => {
        const company = await setUpCompany(db);
        const sent = await readyQuote(company);
        await change(company, sent.id, "send");
        await startQuote(company);
        const numbers = async (filter: Partial<Parameters<typeof listQuotes>[1]>) =>
          (
            await company.run((tx) =>
              listQuotes(tx, { search: "", status: null, customerId: null, ...filter }, PAGE),
            )
          ).items.map((quote) => quote.number);
        expect(await numbers({})).toEqual([2, 1]);
        expect(await numbers({ status: "sent" })).toEqual([1]);
        expect(await numbers({ customerId: newId() })).toEqual([]);
        expect(await numbers({ search: "2 job tester" })).toEqual([2]);
        expect(await numbers({ search: "#2" })).toEqual([2]);
      });

      it("still finds a sent quote by the name it shows after the customer is renamed", async () => {
        const company = await setUpCompany(db);
        const sent = await readyQuote(company);
        await change(company, sent.id, "send");
        await company.run(async (tx) => {
          const { id, revision, email, phone, address, notes } = await getCustomer(tx, company.customerId);
          await updateCustomer(tx, id, revision, { name: "Zoe Renamed", email, phone, address, notes });
        });
        for (const search of ["Ana Tester", "Zoe"]) {
          const page = await company.run((tx) =>
            listQuotes(tx, { search, status: null, customerId: null }, PAGE),
          );
          expect(page.items.map((quote) => quote.customerName)).toEqual(["Ana Tester"]);
        }
      });
    });

    describe("files, links and acceptance", () => {
      it("adds, lists and removes attachments", async () => {
        const company = await setUpCompany(db);
        const quote = await startQuote(company);
        const file = {
          id: newId(),
          quoteId: quote.id,
          fileName: "baño.jpg",
          contentType: "image/jpeg",
          byteSize: 5_000_000_000,
          storageKey: "k",
          createdAt: NOW,
        };
        await company.run((tx) => addAttachment(tx, file));
        expect(await company.run((tx) => listAttachments(tx, quote.id))).toEqual([file]);
        expect(await company.run((tx) => removeAttachment(tx, file.id))).toEqual(file);
        await expect(company.run((tx) => removeAttachment(tx, file.id))).rejects.toMatchObject({
          code: "not_found",
        });
      });

      it("opens a public link until it expires or is revoked", async () => {
        const company = await setUpCompany(db);
        const quote = await startQuote(company);
        const link = { id: newId(), quoteId: quote.id, version: 1, tokenHash: "h", createdAt: NOW, expiresAt: new Date(NOW.getTime() + DAY) };
        await company.run((tx) => createPublicLink(tx, link));
        const find = (hash: string, now = NOW) => company.run((tx) => findOpenPublicLink(tx, hash, now));
        expect(await find("h")).toMatchObject({ quoteId: quote.id, version: 1 });
        expect(await find("other")).toBeNull();
        expect(await find("h", link.expiresAt)).toBeNull();
        expect(await company.run((tx) => revokePublicLinks(tx, quote.id, NOW))).toBe(1);
        expect(await company.run((tx) => revokePublicLinks(tx, quote.id, NOW))).toBe(0);
        expect(await find("h")).toBeNull();
      });
    });
  });
}
