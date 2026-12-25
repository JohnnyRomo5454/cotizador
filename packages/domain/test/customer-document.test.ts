import { describe, expect, it } from "vitest";
import { calculateQuote, customerDocument, type CustomerDocumentSource } from "../src/index.ts";

const line = {
  id: "a",
  description: "Paint",
  unit: "sq_ft",
  quantityThousandths: 10_000,
  unitPriceCents: 250,
  unitCostCents: 100,
} as const;

const source = {
  locale: "en",
  currency: "USD",
  sentOn: null,
  companyName: "Test Renovations",
  customerName: "Ana Tester",
  customerAddress: "1 Test Street",
  number: 7,
  version: 1,
  title: "Job",
  notes: "Thanks",
  validUntil: null,
  validityDays: 30,
  lines: [line],
  discount: null,
  taxes: [{ id: "t", name: "Tax", ratePpm: 100_000 }],
  deposit: null,
  privateNotes: "secret note",
  margin: { costCents: 1000 },
} satisfies CustomerDocumentSource & Record<string, unknown>;

describe("customerDocument", () => {
  it("has the same totals as the quote and nothing internal", () => {
    const document = customerDocument(source);
    const totals = calculateQuote({ lines: [line], discount: null, taxes: source.taxes, deposit: null });
    expect(document.totals.totalCents).toBe(totals.totalCents);
    expect(document.lines[0]?.totalCents).toBe(2_500);
    const text = JSON.stringify(document);
    expect(text).not.toMatch(/cost|margin|private|secret/i);
  });
});
