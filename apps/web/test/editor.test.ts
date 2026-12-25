import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { liveTotals, readForm, type QuoteForm } from "../src/editor/form.ts";
import { decideStart, DraftSaver, type Backup, type SaveStatus } from "../src/editor/saver.ts";

const CUSTOMER = "00000000-0000-4000-8000-000000000001";
const LINE = "00000000-0000-4000-8000-000000000002";

function form(overrides: Partial<QuoteForm> = {}): QuoteForm {
  return {
    customerId: CUSTOMER,
    title: "Job",
    notes: "",
    privateNotes: "",
    validityDays: "30",
    lines: [{ id: LINE, priceItemId: null, description: "Paint", unit: "sq_ft", quantity: "10", price: "2.50", costCents: 100, reason: null, quantityCheck: null, optional: false }],
    discount: { kind: "none", value: "" },
    deposit: { kind: "rate", value: "30" },
    taxes: [{ id: "t", name: "Tax", rate: "10" }],
    ...overrides,
  };
}
const line = (changes: Partial<QuoteForm["lines"][number]>) =>
  form().lines.map((each) => ({ ...each, ...changes }));

describe("readForm", () => {
  it("turns fields into integers", () => {
    const { draft, errors } = readForm(form(), "USD");
    expect(errors).toEqual({});
    expect(draft?.lines[0]).toMatchObject({ quantityThousandths: 10_000, unitPriceCents: 250 });
    expect(draft?.deposit).toEqual({ kind: "rate", ratePpm: 300_000 });
  });

  it("treats an empty price as no price, not as zero", () => {
    expect(readForm(form({ lines: line({ price: " " }) }), "USD").draft?.lines[0]?.unitPriceCents).toBeNull();
    expect(readForm(form({ lines: line({ price: "0" }) }), "USD").draft?.lines[0]?.unitPriceCents).toBe(0);
  });

  it("names the field that is wrong and saves nothing", () => {
    const wrong = form({
      title: "  ",
      validityDays: "400",
      lines: line({ description: "", quantity: "ten", price: "1.234" }),
      discount: { kind: "rate", value: "200" },
      taxes: [{ id: "t", name: "", rate: "" }],
    });
    expect(readForm(wrong, "USD")).toEqual({
      draft: null,
      errors: {
        title: "required",
        validityDays: "days",
        [`line.${LINE}.description`]: "required",
        [`line.${LINE}.quantity`]: "quantity",
        [`line.${LINE}.price`]: "price",
        discount: "percent",
        "tax.t.rate": "percent",
        "tax.t.name": "required",
      },
    });
  });
});

describe("liveTotals", () => {
  it("adds up what can be read", () => {
    const result = liveTotals(form(), "USD");
    expect(result?.totals.totalCents).toBe(2_750);
    expect(result?.margin?.marginCents).toBe(1_500);
  });

  it("keeps adding while a name is still empty", () => {
    const result = liveTotals(form({ lines: line({ description: "" }), taxes: [{ id: "t", name: "", rate: "10" }] }), "USD");
    expect(result?.totals.totalCents).toBe(2_750);
  });

  it("shows no margin when a line cannot be read", () => {
    expect(liveTotals(form({ lines: line({ quantity: "" }) }), "USD")?.margin).toBeNull();
  });

  it("says so when the amounts are too large", () => {
    expect(liveTotals(form({ lines: line({ quantity: "9999999999", price: "99999999999" }) }), "USD")).toBeNull();
  });
});

describe("DraftSaver", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setUp() {
    const sent: { revision: number; title: string }[] = [];
    const statuses: SaveStatus[] = [];
    let backup: Backup | null = null;
    let finish: (error?: string) => void = () => undefined;
    const saver = new DraftSaver({
      revision: 1,
      saved: JSON.stringify(readForm(form(), "USD").draft),
      delayMs: 500,
      store: (value) => {
        backup = value;
      },
      onStatus: (status) => statuses.push(status),
      codeOf: String,
      send: (revision, draft) => {
        sent.push({ revision, title: draft.title });
        return new Promise((resolve, reject) => {
          finish = (error) => {
            if (error === undefined) resolve({ revision: revision + 1 });
            // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
            else reject(error);
          };
        });
      },
    });
    const type = (title: string) => {
      const next = form({ title });
      saver.update(next, readForm(next, "USD").draft);
    };
    return {
      saver,
      type,
      sent,
      backup: () => backup,
      status: () => statuses.at(-1),
      finish: async (error?: string) => {
        finish(error);
        await vi.advanceTimersByTimeAsync(0);
      },
    };
  }

  it("keeps a change at once and sends it after a pause", async () => {
    const t = setUp();
    t.type("A");
    expect(t.backup()?.form.title).toBe("A");
    expect(t.sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(500);
    expect(t.sent).toEqual([{ revision: 1, title: "A" }]);
    await t.finish();
    expect(t.backup()).toBeNull();
    expect(t.status()).toBe("saved");
  });

  it("sends one request at a time and then what was typed meanwhile", async () => {
    const t = setUp();
    t.type("A");
    await vi.advanceTimersByTimeAsync(500);
    t.type("AB");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.sent).toHaveLength(1);
    await t.finish();
    expect(t.sent[1]).toEqual({ revision: 2, title: "AB" });
  });

  it("does not forget a change that returns to the saved text while another is on its way", async () => {
    const t = setUp();
    t.type("A");
    await vi.advanceTimersByTimeAsync(500);
    t.type("Job");
    await t.finish();
    expect(t.sent[1]).toEqual({ revision: 2, title: "Job" });
  });

  it("keeps the text on the device when a save fails, and can try again", async () => {
    const t = setUp();
    t.type("A");
    await vi.advanceTimersByTimeAsync(500);
    await t.finish("unknown");
    expect(t.status()).toBe("failed");
    expect(t.backup()?.form.title).toBe("A");
    t.saver.flush();
    await t.finish();
    expect(t.status()).toBe("saved");
  });

  it("stops after a conflict instead of overwriting", async () => {
    const t = setUp();
    t.type("A");
    await vi.advanceTimersByTimeAsync(500);
    await t.finish("changed_by_someone_else");
    t.type("AB");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.sent).toHaveLength(1);
    expect(t.status()).toBe("conflict");
    expect(t.backup()?.form.title).toBe("AB");
  });

  it("does not send what is not valid", async () => {
    const t = setUp();
    t.type("");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.sent).toEqual([]);
    expect(t.status()).toBe("invalid");
  });
});

describe("decideStart", () => {
  const draftOf = (value: QuoteForm) => JSON.stringify(readForm(value, "USD").draft);
  const server = { revision: 3, draft: draftOf(form()) };
  const mine = form({ title: "Mine" });

  it("restores changes made on the revision the server still has", () => {
    expect(decideStart({ revision: 3, form: mine, sent: null }, server, draftOf)).toEqual({ kind: "restore", form: mine });
  });

  it("restores when the newer revision is our own last save", () => {
    const backup = { revision: 2, form: mine, sent: server.draft };
    expect(decideStart(backup, server, draftOf).kind).toBe("restore");
  });

  it("asks when someone else saved in between", () => {
    expect(decideStart({ revision: 2, form: mine, sent: null }, server, draftOf).kind).toBe("ask");
  });

  it("ignores a copy that says the same as the server", () => {
    expect(decideStart({ revision: 2, form: form(), sent: null }, server, draftOf).kind).toBe("server");
    expect(decideStart(null, server, draftOf).kind).toBe("server");
  });
});
