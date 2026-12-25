import type { DraftInput, Signature } from "@ai-quotes/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  answerQuestion,
  askQuestion,
  cancelMail,
  changeQuote,
  claimMail,
  createTenantDatabase,
  customerSource,
  declineQuote,
  expireQuotes,
  fingerprintOf,
  getQuote,
  listHistory,
  listMailCopies,
  listQuestions,
  listQuoteMail,
  listQuotes,
  markMailFailed,
  markMailSent,
  migrate,
  queueMail,
  saveDraft,
  setLogo,
  summarizeQuotes,
  updateCompany,
  type Database,
  type TenantDatabase,
} from "../src/index.ts";
import { accept, COMPANY, draftOf, listLine, newId, NOW, setUpCompany, startQuote, type TestCompany } from "./support.ts";

const MINUTE = 60_000;
const DAY = 86_400_000;
const later = (ms: number) => new Date(NOW.getTime() + ms);
const DRAWN: Signature = [[[10, 10], [200, 90], [350, 20]]];

/** What the customer does with a quote that was sent, and the emails about it. */
export function answersSuite(engine: string, openDatabase: () => Promise<Database>): void {
  describe(`the customer's answers on ${engine}`, () => {
    let database: Database;
    let db: TenantDatabase;
    beforeAll(async () => {
      database = await openDatabase();
      await migrate(database);
      db = createTenantDatabase(database);
    });
    afterAll(() => database.close());

    /** Sent: a line of $25 and, unless told otherwise, one of $25 to choose. 10 % tax. */
    async function sentQuote(company: TestCompany, overrides: Partial<DraftInput> = {}) {
      const quote = await startQuote(company);
      const optional = { ...listLine(company), description: "Extra coat", optional: true };
      return company.run(async (tx) => {
        const lines = [listLine(company), optional];
        await saveDraft(tx, quote.id, 1, draftOf(quote, { lines, ...overrides }), company.actor);
        return changeQuote(tx, quote.id, { type: "send", version: 1 }, company.actor);
      });
    }
    const optionalOf = (quote: Awaited<ReturnType<typeof sentQuote>>) => quote.lines.find((line) => line.optional)?.id ?? "";

    describe("accepting", () => {
      it("records who, when, what was chosen, the total and the fingerprint", async () => {
        const company = await setUpCompany(db);
        const sent = await sentQuote(company);
        expect(sent.totals.totalCents).toBe(2_750);
        const chosenLineIds = [optionalOf(sent)];
        const { quote } = await accept(company, sent.id, { chosenLineIds, totalCents: 5_500, signature: DRAWN });
        expect(quote).toMatchObject({ status: "accepted", totals: { totalCents: 5_500 } });
        expect(quote.margin?.costCents).toBe(2_000);
        expect(quote.acceptance).toEqual({
          quoteId: sent.id, version: 1, signerName: "Ana Tester", signature: DRAWN, chosenLineIds,
          totalCents: 5_500, fingerprint: sent.fingerprint, acceptedAt: NOW,
        });
        const history = await company.run((tx) => listHistory(tx, sent.id));
        expect(history.map((entry) => entry.type)).toEqual(["created", "sent", "viewed", "accepted"]);
        // The list and the figures of the company show what was agreed.
        const filter = { search: "", status: null, customerId: null };
        const { items } = await company.run((tx) => listQuotes(tx, filter, { limit: 10, offset: 0 }));
        expect(items[0]?.totalCents).toBe(5_500);
        expect((await company.run(summarizeQuotes)).accepted).toEqual({ count: 1, totalCents: 5_500 });
      });

      it("takes a drawn name on its own, and needs one or the other", async () => {
        const company = await setUpCompany(db);
        const sent = await sentQuote(company);
        await expect(accept(company, sent.id, { signerName: null })).rejects.toThrow("has_signer");
        expect((await company.run((tx) => getQuote(tx, sent.id))).status).toBe("sent");
        const { quote } = await accept(company, sent.id, { signerName: null, signature: DRAWN });
        expect(quote.acceptance).toMatchObject({ signerName: null, signature: DRAWN });
      });

      it("keeps the first of two different acceptances", async () => {
        const company = await setUpCompany(db);
        const sent = await sentQuote(company);
        const results = await Promise.allSettled([
          accept(company, sent.id),
          accept(company, sent.id, { signerName: "Someone Else" }),
          accept(company, sent.id, { chosenLineIds: [optionalOf(sent)], totalCents: 5_500 }),
        ]);
        expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected", "rejected"]);
        expect(results[1]).toMatchObject({ reason: { code: "already_accepted" } });
        expect((await company.run((tx) => getQuote(tx, sent.id))).acceptance?.signerName).toBe("Ana Tester");
      });

      it("refuses a total that is not the real one, and leaves no trace", async () => {
        const company = await setUpCompany(db);
        const sent = await sentQuote(company);
        for (const [totalCents, chosen] of [[1, []], [2_750, [optionalOf(sent)]], [5_500, []]] as const) {
          await expect(accept(company, sent.id, { totalCents, chosenLineIds: [...chosen] })).rejects.toMatchObject({ code: "total_changed" });
        }
        expect(await company.run((tx) => getQuote(tx, sent.id))).toEqual(sent);
      });

      it("refuses a line that does not exist, is not optional or belongs to another quote", async () => {
        const company = await setUpCompany(db);
        const sent = await sentQuote(company);
        const other = await sentQuote(company);
        for (const id of [newId(), sent.lines[0]?.id ?? "", optionalOf(other)]) {
          await expect(accept(company, sent.id, { chosenLineIds: [id], totalCents: 5_500 })).rejects.toMatchObject({ code: "unknown_option" });
        }
      });

      it("refuses an old version, one being changed, and one past its last day", async () => {
        const company = await setUpCompany(db);
        const sent = await sentQuote(company);
        await expect(accept(company, sent.id, {}, later(31 * DAY))).rejects.toMatchObject({ reason: "past_validity" });
        const revised = await company.run((tx) => changeQuote(tx, sent.id, { type: "revise", version: 1 }, company.actor));
        await expect(accept(company, sent.id)).rejects.toMatchObject({ reason: "stale_version" });
        await expect(accept(company, sent.id, { version: 2 })).rejects.toMatchObject({ reason: "not_allowed" });
        await company.run((tx) => changeQuote(tx, sent.id, { type: "send", version: 2 }, company.actor));
        await expect(accept(company, sent.id)).rejects.toMatchObject({ reason: "stale_version" });
        const { quote } = await accept(company, sent.id, { version: 2 });
        expect(quote.acceptance?.version).toBe(2);
        expect(revised.fingerprint).toBeNull();
      });

      it("refuses in the database itself a record of another version or fingerprint", async () => {
        const company = await setUpCompany(db);
        const sent = await sentQuote(company);
        const insert = (version: number, fingerprint: string | null) =>
          company.run((tx) =>
            tx.query(
              `INSERT INTO acceptance (quote_id, version, signer_name, accepted_at, total_cents, fingerprint)
               VALUES ($1, $2, 'x', $3, 1, $4)`,
              [sent.id, version, NOW.toISOString(), fingerprint],
            ),
          );
        await expect(insert(1, "0".repeat(64))).rejects.toThrow("does not match");
        await expect(insert(1, null)).rejects.toThrow("does not match");
        await company.run((tx) => changeQuote(tx, sent.id, { type: "revise", version: 1 }, company.actor));
        await expect(insert(2, "0".repeat(64))).rejects.toThrow("does not match");
      });
    });

    describe("the fingerprint", () => {
      it("depends on what the customer was offered and on nothing internal", async () => {
        const company = await setUpCompany(db);
        const [first] = [await sentQuote(company)];
        const again = await company.run((tx) => getQuote(tx, first.id));
        expect(first.fingerprint).toMatch(/^[0-9a-f]{64}$/);
        expect(await fingerprintOf(again)).toBe(first.fingerprint);
        const [line] = again.lines;
        if (line === undefined) throw new Error("The quote has no lines.");
        const changes: Partial<typeof again>[] = [
          { title: "Job " }, { notes: "More" }, { validUntil: "2026-06-10" }, { locale: "es" }, { taxes: [] },
          { lines: [{ ...line, unitPriceCents: 251 }] }, { lines: [{ ...line, optional: true }] },
          { deposit: { kind: "fixed", amountCents: 1 } }, { discount: { kind: "rate", ratePpm: 1 } },
        ];
        const prints = await Promise.all(changes.map((each) => fingerprintOf({ ...again, ...each })));
        expect(new Set([...prints, first.fingerprint]).size).toBe(changes.length + 1);
        expect(await fingerprintOf({ ...again, privateNotes: "x", lines: again.lines.map((each) => ({ ...each, unitCostCents: 9, reason: "why" })) }))
          .toBe(first.fingerprint);
      });

      it("does not let a version be accepted if it was changed behind the app", async () => {
        const company = await setUpCompany(db);
        const sent = await sentQuote(company);
        await database.transaction(async (tx) => {
          await tx.executeScript("ALTER TABLE quote_version DISABLE TRIGGER frozen_version");
          // An owner that is not a superuser sees no row until it says which company it means.
          await tx.query("SELECT set_config('app.tenant_id', $1, true)", [company.tenantId]);
          const altered = await tx.query("UPDATE quote_version SET notes = 'Altered' WHERE quote_id = $1 RETURNING 1", [sent.id]);
          expect(altered).toHaveLength(1);
          await tx.executeScript("ALTER TABLE quote_version ENABLE TRIGGER frozen_version");
        });
        await expect(accept(company, sent.id)).rejects.toMatchObject({ code: "version_altered" });
      });

      it("keeps language, logo and time zone of the day it was sent", async () => {
        const company = await setUpCompany(db);
        await company.run((tx) => setLogo(tx, { key: "first", type: "image/png" }));
        const sent = await sentQuote(company, { locale: "es" });
        await company.run(async (tx) => {
          await setLogo(tx, { key: "second", type: "image/jpeg" });
          await updateCompany(tx, 1, { ...COMPANY, name: "Renamed", timeZone: "Asia/Tokyo" });
        });
        const quote = await company.run((tx) => getQuote(tx, sent.id));
        expect(quote.sentParties?.logo).toEqual({ key: "first", type: "image/png" });
        expect(customerSource(quote)).toMatchObject({ companyName: "Test Renovations", sentOn: "2026-05-10", locale: "es" });
        expect(await fingerprintOf(quote)).toBe(sent.fingerprint);
      });
    });

    it("sends in the currency of the company, and what was sent in dollars stays readable", async () => {
      const company = await setUpCompany(db);
      await company.run((tx) => updateCompany(tx, 1, { ...COMPANY, currency: "MXN" }));
      const sent = await sentQuote(company);
      const quote = await company.run((tx) => getQuote(tx, sent.id));
      expect(customerSource(quote).currency).toBe("MXN");
      expect(await fingerprintOf(quote)).toBe(quote.fingerprint);

      // Before there were other currencies, nothing said that it was in dollars.
      const other = await setUpCompany(db);
      const { sentParties, ...inDollars } = await sentQuote(other);
      if (sentParties === null) throw new Error("The quote was not sent.");
      expect(await fingerprintOf({ ...inDollars, sentParties: { ...sentParties, currency: "USD" } })).toBe(inDollars.fingerprint);
      expect(await fingerprintOf({ ...inDollars, sentParties: { ...sentParties, currency: "CAD" } })).not.toBe(inDollars.fingerprint);
    });

    it("declines with a reason, once, and not after accepting", async () => {
      const company = await setUpCompany(db);
      const sent = await sentQuote(company);
      const decline = (id: string) =>
        company.run((tx) => declineQuote(tx, id, { version: 1, reason: "Too expensive" }, { userId: null, now: NOW }));
      expect((await decline(sent.id)).status).toBe("declined");
      expect((await decline(sent.id)).status).toBe("declined");
      const history = await company.run((tx) => listHistory(tx, sent.id));
      expect(history.slice(-2)).toMatchObject([{ type: "viewed", note: null }, { type: "declined", note: "Too expensive" }]);
      await expect(accept(company, sent.id)).rejects.toMatchObject({ reason: "not_allowed" });
      const other = await sentQuote(company);
      await accept(company, other.id);
      await expect(decline(other.id)).rejects.toMatchObject({ reason: "not_allowed" });
    });

    it("closes what expired, once, and leaves the rest", async () => {
      const company = await setUpCompany(db);
      const [old, open, accepted] = [
        await sentQuote(company, { validityDays: 1 }), await sentQuote(company), await sentQuote(company, { validityDays: 1 }),
      ];
      await accept(company, accepted.id);
      const run = (now: Date, limit = 10) => company.run((tx) => expireQuotes(tx, now, limit));
      expect(await run(later(DAY))).toBe(0);
      expect(await Promise.all([run(later(2 * DAY)), run(later(2 * DAY))])).toEqual([1, 0]);
      const statuses = await Promise.all([old, open, accepted].map((each) => company.run((tx) => getQuote(tx, each.id))));
      expect(statuses.map((each) => each.status)).toEqual(["expired", "sent", "accepted"]);
    });

    it("closes many in short transactions, the oldest first", async () => {
      const company = await setUpCompany(db);
      const quotes: string[] = [];
      for (let count = 0; count < 5; count += 1) quotes.push((await sentQuote(company, { validityDays: 1 })).id);
      const run = () => company.run((tx) => expireQuotes(tx, later(2 * DAY), 2));
      const statuses = () => Promise.all(quotes.map(async (id) => (await company.run((tx) => getQuote(tx, id))).status));
      expect(await run()).toBe(2);
      expect(await statuses()).toEqual(["expired", "expired", "sent", "sent", "sent"]);
      expect([await run(), await run(), await run()]).toEqual([2, 1, 0]);
      expect(await statuses()).toEqual(Array.from({ length: 5 }, () => "expired"));
    });

    it("keeps a question once, answers it once, and limits how many there are", async () => {
      const company = await setUpCompany(db);
      const { id: quoteId } = await sentQuote(company);
      const id = newId();
      const ask = (questionId: string) =>
        company.run((tx) => askQuestion(tx, { id: questionId, quoteId, version: 1, text: "When can you start?" }, NOW));
      await Promise.all([ask(id), ask(id)]);
      const answer = (text: string, now = NOW) =>
        company.run((tx) => answerQuestion(tx, quoteId, id, text, { ...company.actor, now }));
      expect((await answer("On Monday")).isNew).toBe(true);
      expect((await answer("On Monday", later(1))).isNew).toBe(false);
      await expect(answer("On Tuesday")).rejects.toMatchObject({ code: "already_answered" });
      expect(await company.run((tx) => listQuestions(tx, quoteId))).toEqual([
        { id, version: 1, text: "When can you start?", askedAt: NOW, answer: "On Monday", answeredAt: NOW },
      ]);
      for (let count = 1; count < 20; count += 1) await ask(newId());
      await expect(ask(newId())).rejects.toMatchObject({ code: "too_many_questions" });
    });

    describe("mail", () => {
      const queue = (company: TestCompany, quoteId: string, dueOn = "2026-05-10") => {
        const mail = { id: newId(), quoteId, version: 1, kind: "reminder" as const, questionId: null, recipient: "ana@example.test", dueOn };
        return company.run((tx) => queueMail(tx, mail, NOW));
      };

      it("is queued once and taken once, when its day comes", async () => {
        const company = await setUpCompany(db);
        const { id } = await sentQuote(company);
        await Promise.all([queue(company, id, "2026-06-06"), queue(company, id, "2026-06-06")]);
        const claim = (today: string) => company.run((tx) => claimMail(tx, today, NOW));
        expect(await claim("2026-06-05")).toBeNull();
        const taken = await Promise.all([claim("2026-06-06"), claim("2026-06-06")]);
        expect(taken.filter((mail) => mail !== null)).toMatchObject([{ kind: "reminder", recipient: "ana@example.test", attempts: 1 }]);
      });

      it("tries again after ten minutes, and gives up after five times", async () => {
        const company = await setUpCompany(db);
        const { id } = await sentQuote(company);
        await queue(company, id);
        for (let attempt = 1; attempt <= 5; attempt += 1) {
          const now = later(attempt * 11 * MINUTE);
          const mail = await company.run((tx) => claimMail(tx, "2026-05-10", now));
          expect(mail?.attempts).toBe(attempt);
          await company.run((tx) => markMailFailed(tx, mail?.id ?? "", now));
          expect(await company.run((tx) => claimMail(tx, "2026-05-10", later(attempt * 11 * MINUTE + MINUTE)))).toBeNull();
        }
        expect(await company.run((tx) => claimMail(tx, "2026-05-10", later(DAY)))).toBeNull();
        expect(await company.run((tx) => listQuoteMail(tx, id))).toMatchObject([{ status: "failed" }]);
      });

      it("takes over a delivery that never finished, and keeps text only when told to", async () => {
        const company = await setUpCompany(db);
        const [first, second] = [await sentQuote(company), await sentQuote(company)];
        await queue(company, first.id);
        await queue(company, second.id);
        const claim = (now: Date) => company.run((tx) => claimMail(tx, "2026-05-10", now));
        const [one, two] = [await claim(NOW), await claim(NOW)];
        await company.run((tx) => cancelMail(tx, two?.id ?? "", NOW));
        expect(await claim(later(9 * MINUTE))).toBeNull();
        expect(await claim(later(11 * MINUTE))).toMatchObject({ id: one?.id, attempts: 2 });
        await company.run((tx) => markMailSent(tx, one?.id ?? "", null, NOW));
        expect(await company.run((tx) => listMailCopies(tx, 10))).toEqual([]);
        await company.run((tx) => markMailSent(tx, one?.id ?? "", { subject: "Hi", body: "Text" }, NOW));
        expect(await company.run((tx) => listMailCopies(tx, 10))).toMatchObject([{ subject: "Hi", body: "Text" }]);
      });
    });
  });
}
