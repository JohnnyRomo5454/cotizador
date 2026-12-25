import { deflateSync } from "node:zlib";
import { renderQuotePdf, type QuotePdf } from "@ai-quotes/adapters/pdf";
import { currencyNote, currencySchema, customerDocument, DOCUMENT_TEXT, formatMoney, type CustomerDocumentSource } from "@ai-quotes/domain";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { readPicture } from "../packages/adapters/src/pdf/picture.ts";

const FINGERPRINT = "0123456789abcdef".repeat(4);
const SOURCE: CustomerDocumentSource = {
  locale: "es",
  currency: "USD",
  companyName: "Maple Harbor Renovations",
  customerName: "Iñaki Muñoz Nguyễn",
  customerAddress: "34 Elm Court\nSuite 5",
  number: 12,
  version: 2,
  title: "Remodelación de baño",
  notes: "",
  sentOn: "2026-05-10",
  validUntil: "2026-06-09",
  validityDays: 30,
  discount: { kind: "rate", ratePpm: 50_000 },
  taxes: [{ id: "t", name: "Impuesto", ratePpm: 88_750 }],
  deposit: { kind: "rate", ratePpm: 300_000 },
  lines: [],
};
type Line = CustomerDocumentSource["lines"][number];
const line = (index: number, overrides: Partial<Line> = {}): Line => ({
  id: `line-${String(index)}`,
  description: `Instalación de azulejo, pared ${String(index)}`,
  unit: "sq_ft",
  quantityThousandths: 1_000 * index + 250,
  unitPriceCents: 1_175 + index,
  ...overrides,
});

function quote(source: Partial<CustomerDocumentSource>, chosen: string[] = [], overrides: Partial<QuotePdf> = {}): QuotePdf {
  return {
    document: customerDocument({ ...SOURCE, ...source }, chosen),
    sentAt: new Date("2026-05-10T15:00:00Z"),
    timeZone: "America/New_York",
    fingerprint: FINGERPRINT,
    acceptance: null,
    logo: null,
    ...overrides,
  };
}

interface Word {
  readonly text: string;
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
}

/** Reads the file back with a program that is not ours. */
async function read(bytes: Uint8Array): Promise<{ pages: Word[][]; text: string; images: number }> {
  const file = await getDocument({ data: bytes.slice(), verbosity: 0, useSystemFonts: false }).promise;
  const pages: Word[][] = [];
  for (let number = 1; number <= file.numPages; number += 1) {
    const page = await file.getPage(number);
    const { items } = await page.getTextContent();
    pages.push(
      items.flatMap((item) => {
        if (!("str" in item) || item.str.trim() === "") return [];
        const [left, bottom] = [Number(item.transform[4]), Number(item.transform[5])];
        return [{ text: item.str, left, right: left + item.width, bottom }];
      }),
    );
  }
  await file.loadingTask.destroy();
  const images = new TextDecoder("latin1").decode(bytes).split("/Logo Do").length - 1;
  return { pages, text: pages.flat().map((word) => word.text).join("\n"), images };
}

function expectInsidePage(pages: readonly Word[][]): void {
  for (const word of pages.flat()) {
    expect(word.left).toBeGreaterThanOrEqual(47);
    expect(word.right).toBeLessThanOrEqual(612 - 47);
    expect(word.bottom).toBeGreaterThanOrEqual(40);
    expect(word.bottom).toBeLessThanOrEqual(792 - 47);
  }
}

describe("the PDF of a quote", () => {
  it("prints the same amounts as the document, in several pages", async () => {
    const lines = Array.from({ length: 60 }, (_, index) => line(index + 1));
    const printed = quote({ lines, notes: "¿Dudas? ¡Llámanos! ".repeat(120) });
    const { pages, text } = await read(await renderQuotePdf(printed));
    const { totals } = printed.document;
    expect(pages.length).toBeGreaterThanOrEqual(3);
    for (const amount of [totals.subtotalCents, ...totals.taxes.map((tax) => tax.amountCents), totals.totalCents, totals.suggestedDepositCents]) {
      expect(text).toContain(formatMoney(amount, "es", "USD"));
    }
    for (const each of printed.document.lines) {
      expect(text).toContain(each.description);
      expect(text).toContain(formatMoney(each.totalCents ?? -1, "es", "USD"));
    }
    expect(text).toContain("Iñaki Muñoz Nguyễn");
    expect(text).toContain("¿Dudas? ¡Llámanos!");
    expect(text).toContain(FINGERPRINT);
    expectInsidePage(pages);
    for (const [index, words] of pages.entries()) {
      expect(words.at(-1)?.text).toBe(DOCUMENT_TEXT.es.page(index + 1, pages.length));
    }
    // The table says what its columns are on every page it reaches.
    expect(pages.slice(0, 2).every((words) => words.some((word) => word.text === DOCUMENT_TEXT.es.quantity))).toBe(true);
  });

  it("gives the same bytes every time, and other bytes for another offer", async () => {
    const [first, second, other] = [
      await renderQuotePdf(quote({ lines: [line(1)] })),
      await renderQuotePdf(quote({ lines: [line(1)] })),
      await renderQuotePdf(quote({ lines: [line(2)] })),
    ];
    expect(second).toEqual(first);
    expect(other).not.toEqual(first);
  });

  it.each(currencySchema.options)("prints amounts in %s, and says which they are", async (currency) => {
    const printed = quote({ lines: [line(1)], currency });
    const { pages, text } = await read(await renderQuotePdf(printed));
    expect(text).toContain(formatMoney(printed.document.totals.totalCents, "es", currency));
    const note = currencyNote(currency, "es");
    if (note === null) expect(text).not.toContain("Montos en");
    else expect(text).toContain(note);
    expectInsidePage(pages);
  });

  it("says who accepted, when, and what they added", async () => {
    const lines = [line(1), line(2, { optional: true }), line(3, { optional: true })];
    const accepted = quote({ lines, locale: "en" }, ["line-3"], {
      acceptance: { signerName: "Iñaki Muñoz", signature: [[[10, 10], [90, 90], [300, 20]]], acceptedAt: new Date("2026-05-12T19:05:00Z") },
    });
    const { text } = await read(await renderQuotePdf(accepted));
    expect(text).toContain("Accepted by Iñaki Muñoz");
    expect(text).toContain("May 12, 2026, 3:05 PM (America/New York)");
    expect(text).toContain("not a certified signature");
    expect(text.split("\n")).toEqual(expect.arrayContaining(["Added", "Not added"]));
    expect(text).toContain(formatMoney(accepted.document.totals.totalCents, "en", "USD"));
    const open = await read(await renderQuotePdf(quote({ lines, locale: "en" })));
    expect(open.text).toContain("Not part of the total unless they are added.");
    expect(open.text).not.toMatch(/Accepted|\nAdded/);
  });

  it.each([
    ["one endless word", { lines: [line(1, { description: "x".repeat(500) })], title: "W".repeat(200) }],
    ["enormous amounts", { lines: [line(1, { unit: "lump_sum", quantityThousandths: 9_007_199_254, unitPriceCents: 999_999 })] }],
    ["endless names", { companyName: "Compañía ".repeat(22).trim(), customerName: "Ñ".repeat(200), lines: [line(1)] }],
    ["a long tax", { taxes: [{ id: "t", name: "Impuesto ventas ".repeat(6).trim(), ratePpm: 1 }], lines: [line(1)] }],
    ["characters it does not have", { title: "漢字 🛁 \u202Eabc\u0301", lines: [line(1, { description: "½ × 3″ “ok” – ﬁn" })] }],
    ["no lines", { lines: [] }],
    ["a line longer than its page leaves", { lines: [...Array.from({ length: 20 }, (_, index) => line(index + 1)), line(99, { description: "Descripción larga ".repeat(27) })] }],
  ] as const)("keeps %s inside the page", async (_, source) => {
    const { pages, text } = await read(await renderQuotePdf(quote(source)));
    expectInsidePage(pages);
    expect(text).toContain("Total");
  });

  it("writes on several lines what does not fit, without losing any of it", async () => {
    const description = `Retirar ${"azulejo viejo y ".repeat(28)}limpiar`;
    const { text } = await read(await renderQuotePdf(quote({ lines: [line(1, { description })] })));
    expect(text.replace(/\s+/g, " ")).toContain(description);
  });
});

/** Writes a PNG with rows that are not filtered, or filtered the way it is told. */
function png(width: number, height: number, depth: number, color: number, rows: Uint8Array, extra: [string, number[]][] = [], interlaced = 0) {
  const chunk = (name: string, content: Uint8Array) => {
    const result = Buffer.alloc(12 + content.length);
    result.writeUInt32BE(content.length, 0);
    result.write(name, 4, "latin1");
    result.set(content, 8);
    return result;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([depth, color, 0, 0, interlaced], 8);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", header),
      ...extra.map(([name, content]) => chunk(name, Uint8Array.from(content))),
      chunk("IDAT", deflateSync(rows)),
      chunk("IEND", new Uint8Array()),
    ]),
  );
}
const pixels = async (file: Uint8Array) => {
  const picture = await readPicture(file, "image/png");
  return picture === null ? null : [...picture.bytes];
};

describe("a logo in the PDF", () => {
  it.each([
    ["gray, 1 bit", png(2, 1, 1, 0, Uint8Array.of(0, 0b01000000)), [0, 0, 0, 255, 255, 255]],
    ["gray, 16 bits", png(1, 1, 16, 0, Uint8Array.of(0, 0x80, 0)), [128, 128, 128]],
    ["gray with a transparent shade", png(2, 1, 8, 0, Uint8Array.of(0, 9, 7), [["tRNS", [0, 9]]]), [255, 255, 255, 7, 7, 7]],
    ["gray with alpha", png(1, 1, 8, 4, Uint8Array.of(0, 0, 0)), [255, 255, 255]],
    ["a palette with transparency", png(2, 1, 4, 3, Uint8Array.of(0, 0x01), [["PLTE", [1, 2, 3, 4, 5, 6]], ["tRNS", [255, 0]]]), [1, 2, 3, 255, 255, 255]],
    ["color, 16 bits", png(1, 1, 16, 2, Uint8Array.of(0, 255, 255, 0, 0, 255, 255)), [255, 0, 255]],
    ["color with alpha", png(1, 1, 8, 6, Uint8Array.of(0, 0, 0, 0, 51)), [204, 204, 204]],
    ["each filter", png(2, 5, 8, 0, Uint8Array.of(0, 10, 20, 1, 5, 5, 2, 1, 1, 3, 3, 2, 4, 1, 1)),
      [10, 20, 5, 10, 6, 11, 6, 10, 7, 11].flatMap((value) => [value, value, value])],
    // The corner, then its row, the last row, the middle column and the middle row.
    ["interlaced", png(3, 3, 8, 0, Uint8Array.of(0, 1, 0, 3, 0, 7, 9, 0, 2, 0, 8, 0, 4, 5, 6), [], 1),
      [1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((value) => [value, value, value])],
  ])("reads a PNG in %s", async (_, file, expected) => {
    expect(await pixels(file)).toEqual(expected);
  });

  it("makes a large one smaller and keeps its shape", async () => {
    const [width, height] = [1_000, 250];
    const row = Uint8Array.from({ length: 1 + width }, (_, index) => (index === 0 ? 0 : 200));
    const picture = await readPicture(png(width, height, 8, 0, Buffer.concat(Array.from({ length: height }, () => row))), "image/png");
    expect(picture).toMatchObject({ width: 334, height: 84 });
    expect(new Set(picture?.bytes)).toEqual(new Set([200]));
  });

  it("prepares an enormous one without stopping everything else, and only once", async () => {
    const [width, height] = [3_000, 3_000];
    const data = Buffer.alloc((1 + width * 4) * height, 4);
    const file = png(width, height, 8, 6, data);
    let longest = 0;
    let last = performance.now();
    const pulse = setInterval(() => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
    }, 5);
    const [first, second] = await Promise.all([readPicture(file, "image/png"), readPicture(file.slice(), "image/png")]);
    clearInterval(pulse);
    expect(first).toMatchObject({ width: 120, height: 120 });
    expect(second).toBe(first);
    // It takes far longer than this in one piece.
    expect(longest).toBeLessThan(1_000);
  });

  it("does without one that is damaged, dishonest or of another kind", async () => {
    const good = png(2, 1, 8, 0, Uint8Array.of(0, 1, 2));
    const damaged = [
      good.slice(0, 20), good.slice(0, -24), png(2, 2, 8, 0, Uint8Array.of(0, 1, 2)), png(2, 1, 8, 0, Uint8Array.of(9, 1, 2)),
      png(60_000, 60_000, 8, 6, Uint8Array.of(0)), png(0, 1, 8, 0, Uint8Array.of(0)), png(1, 1, 8, 5, Uint8Array.of(0, 1)),
    ];
    for (const [index, file] of damaged.entries()) {
      expect(await readPicture(file, "image/png"), `picture ${String(index)}`).toBeNull();
    }
    const jpegs = [Uint8Array.of(0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9), Uint8Array.of(0xff, 0xd8, 0xff), new Uint8Array(40)];
    for (const file of jpegs) expect(await readPicture(file, "image/jpeg")).toBeNull();
    expect(await readPicture(good, "image/webp")).toBeNull();
    const bytes = await renderQuotePdf(quote({ lines: [line(1)] }, [], { logo: { bytes: jpegs[0] ?? good, type: "image/jpeg" } }));
    expect((await read(bytes)).images).toBe(0);
  });

  it("places a PNG and a JPEG at the top", async () => {
    const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 20, 0, 60, 1, 1, 0x11, 0, 0xff, 0xd9);
    expect(await readPicture(jpeg, "image/jpeg")).toMatchObject({ width: 60, height: 20, entries: expect.stringContaining("DeviceGray") as string });
    for (const logo of [{ bytes: jpeg, type: "image/jpeg" }, { bytes: png(2, 1, 8, 0, Uint8Array.of(0, 1, 2)), type: "image/png" }]) {
      expect((await read(await renderQuotePdf(quote({ lines: [line(1)] }, [], { logo })))).images).toBe(1);
    }
  });
});
