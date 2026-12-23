import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTenantDatabase,
  duplicateQuote,
  finishAiCall,
  getAiUsage,
  getQuote,
  listAiCalls,
  migrate,
  saveDraft,
  startAiCall,
  type AiLimits,
  type Database,
  type TenantDatabase,
} from "../src/index.ts";
import { draftOf, listLine, newId, NO_LIMITS, NOW, setUpCompany, startQuote, type TestCompany } from "./support.ts";

const HOUR = 3_600_000;
const later = (hours: number) => new Date(NOW.getTime() + hours * HOUR);

/** Records of the calls to a model and what the assistant leaves on a line. */
export function aiCallsSuite(engine: string, openDatabase: () => Promise<Database>): void {
  describe(`assistant records on ${engine}`, () => {
    let database: Database;
    let db: TenantDatabase;
    beforeAll(async () => {
      database = await openDatabase();
      await migrate(database);
      db = createTenantDatabase(database);
    });
    afterAll(() => database.close());

    const call = (company: TestCompany, quoteId: string, changes: { id?: string; reserveMicros?: number; now?: Date } = {}) => ({
      id: newId(), quoteId, userId: company.userId, model: "test-model", reserveMicros: 100, now: NOW, ...changes,
    });
    const setUp = async () => {
      const company = await setUpCompany(db);
      const quote = await startQuote(company);
      const start = (changes: Parameters<typeof call>[2] = {}, limits: AiLimits = NO_LIMITS) =>
        company.run((tx) => startAiCall(tx, call(company, quote.id, changes), limits));
      return { company, quote, start };
    };

    it("gives a repeated request the first answer and never charges it twice", async () => {
      const { company, start } = await setUp();
      const id = newId();
      expect(await start({ id })).toBeNull();
      expect(await start({ id })).toMatchObject({ status: "started", result: null });
      const done = { status: "succeeded", inputTokens: 10, outputTokens: 5, costMicros: 40, result: { lines: [1] }, now: later(1) } as const;
      await company.run((tx) => finishAiCall(tx, id, done));
      // A late second ending does not replace the first one.
      await company.run((tx) => finishAiCall(tx, id, { ...done, status: "failed", costMicros: 9_999, result: null }));
      expect(await start({ id })).toMatchObject({ status: "succeeded", costMicros: 40, result: { lines: [1] } });
      expect(await company.run((tx) => getAiUsage(tx, later(1)))).toEqual({
        callsToday: 1, callsThisMonth: 1, microsThisMonth: 40,
      });
    });

    it("refuses an id that belongs to another quote", async () => {
      const { company, start } = await setUp();
      const id = newId();
      await start({ id });
      const other = await startQuote(company);
      await expect(
        company.run((tx) => startAiCall(tx, call(company, other.id, { id }), NO_LIMITS)),
      ).rejects.toMatchObject({ code: "ai_call_conflict" });
    });

    it("stops at the calls of a day and starts again when they are a day old", async () => {
      const { start } = await setUp();
      const limits = { ...NO_LIMITS, callsPerDay: 2 };
      await start({}, limits);
      await start({}, limits);
      await expect(start({ now: later(23) }, limits)).rejects.toMatchObject({ code: "ai_limit_reached" });
      expect(await start({ now: later(24) }, limits)).toBeNull();
    });

    it("counts the most a running call can cost, then what it did cost", async () => {
      const { company, start } = await setUp();
      const limits = { ...NO_LIMITS, microsPerMonth: 250 };
      const id = newId();
      await start({ id }, limits);
      await start({}, limits);
      await expect(start({}, limits)).rejects.toMatchObject({ code: "ai_limit_reached" });
      await company.run((tx) =>
        finishAiCall(tx, id, { status: "failed", inputTokens: 0, outputTokens: 0, costMicros: 0, result: null, now: NOW }),
      );
      expect(await start({}, limits)).toBeNull();
      expect(await start({ now: later(24 * 30) }, limits)).toBeNull();
    });

    it("lets only one of two simultaneous calls take the last place", async () => {
      const { start } = await setUp();
      const limits = { ...NO_LIMITS, callsPerDay: 1 };
      const results = await Promise.allSettled([start({}, limits), start({}, limits)]);
      expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    });

    it("keeps the reserved cost when nobody knows what a call was charged", async () => {
      const { company, start } = await setUp();
      const id = newId();
      await start({ id });
      await company.run((tx) =>
        finishAiCall(tx, id, { status: "failed", inputTokens: 0, outputTokens: 0, costMicros: null, result: null, now: NOW }),
      );
      expect(await company.run((tx) => getAiUsage(tx, NOW))).toMatchObject({ microsThisMonth: 100 });
    });

    it("does not count or show the calls of another company", async () => {
      const mine = await setUp();
      const theirs = await setUp();
      const id = newId();
      await theirs.start({ id });
      const limits = { ...NO_LIMITS, callsPerDay: 1 };
      // The same id means nothing across companies.
      expect(await mine.start({ id }, limits)).toBeNull();
      expect(await mine.company.run((tx) => listAiCalls(tx, 10))).toMatchObject([
        { id, status: "started", userName: "Owner", quoteNumber: 1 },
      ]);
      await expect(
        mine.company.run((tx) => startAiCall(tx, call(mine.company, theirs.quote.id), NO_LIMITS)),
      ).rejects.toThrow("foreign key");
    });

    it("keeps why a line was proposed and what is still to confirm, also in a copy", async () => {
      const { company, quote } = await setUp();
      const line = { ...listLine(company), reason: "You asked for paint.", quantityCheck: "missing" as const };
      const saved = await company.run((tx) =>
        saveDraft(tx, quote.id, 1, draftOf(quote, { lines: [line, listLine(company)] }), company.actor),
      );
      expect(saved.lines).toMatchObject([
        { reason: "You asked for paint.", quantityCheck: "missing" },
        { reason: null, quantityCheck: null },
      ]);
      expect(saved.totals.issues).toEqual([{ code: "quantity_to_confirm", lineId: line.id }]);
      const copy = await company.run((tx) => duplicateQuote(tx, quote.id, { id: newId(), newLineId: newId }, company.actor));
      expect((await company.run((tx) => getQuote(tx, copy.id))).lines[0]).toMatchObject({ quantityCheck: "missing" });
    });
  });
}
