import { describe, expect, it } from "vitest";
import {
  centsToText,
  currencyNote,
  currencySchema,
  formatMeasure,
  formatMoney,
  formatPercent,
  formatQuantity,
  parsePercentText,
  parsePriceText,
  parseQuantityText,
  percentToText,
  quantityToText,
  sniffImageType,
} from "../src/index.ts";

describe("typed numbers", () => {
  it("reads quantities without guessing", () => {
    expect(parseQuantityText("12")).toBe(12_000);
    expect(parseQuantityText(" 1.5 ")).toBe(1_500);
    expect(parseQuantityText("1,5")).toBe(1_500);
    expect(parseQuantityText("1,200")).toBe(1_200_000);
    expect(parseQuantityText("1,234.125")).toBe(1_234_125);
    for (const text of ["", "-1", "1.2345", "1,2,3", "12 ft", "1e3", "9".repeat(20)]) {
      expect(parseQuantityText(text), text).toBeNull();
    }
  });

  it("reads percentages up to 100", () => {
    expect(parsePercentText("8.875")).toBe(88_750);
    expect(parsePercentText("8,25 %")).toBe(82_500);
    expect(parsePercentText("100")).toBe(1_000_000);
    for (const text of ["", "100.0001", "-5", "1.23456", "abc"]) {
      expect(parsePercentText(text), text).toBeNull();
    }
  });

  it("writes field text that reads back as the same number", () => {
    for (const cents of [0, 5, 1_250, 123_456_789]) expect(parsePriceText(centsToText(cents), "USD")).toBe(cents);
    for (const amount of [0, 1, 1_500, 120_000, 1_234_567]) {
      expect(parseQuantityText(quantityToText(amount))).toBe(amount);
    }
    for (const ppm of [0, 82_500, 88_750, 1_000_000]) expect(parsePercentText(percentToText(ppm))).toBe(ppm);
    expect(quantityToText(10_000)).toBe("10");
  });

  it("formats amounts exactly in both languages", () => {
    expect(formatMoney(123_456_789, "en", "USD")).toBe("$1,234,567.89");
    expect(formatMoney(123_456_789, "es", "USD")).toBe("$1,234,567.89");
    expect(formatMoney(Number.MAX_SAFE_INTEGER, "en", "USD")).toBe("$90,071,992,547,409.91");
    expect(formatMoney(-5, "en", "USD")).toBe("-$0.05");
    expect(formatQuantity(1_234_500, "en")).toBe("1,234.5");
    expect(formatPercent(88_750, "en")).toBe("8.875%");
    expect(formatPercent(427_584, "en", 1)).toBe("42.8%");
  });

  it("writes each currency with its symbol, and says which one it is", () => {
    const written = currencySchema.options.map((currency) => formatMoney(123_450, "es", currency));
    expect(written).toEqual([
      "$1,234.50", "$1,234.50", "$1,234.50", "€1,234.50", "£1,234.50", "$1,234.50",
      "$1,234.50", "$1,234.50", "$1,234.50", "RD$1,234.50", "Q1,234.50", "S/1,234.50",
    ]);
    expect(currencyNote("CAD", "en")).toBe("Amounts in Canadian dollars (CAD).");
    expect(currencyNote("MXN", "es")).toBe("Montos en pesos mexicanos (MXN).");
    expect(currencyNote("USD", "en")).toBeNull();
    for (const currency of currencySchema.options) {
      expect(parsePriceText(formatMoney(123_450, "en", currency), currency), currency).toBe(123_450);
    }
  });
});

const ascii = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));

describe("sniffImageType", () => {
  it("trusts the bytes and nothing else", () => {
    expect(sniffImageType(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffImageType(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(sniffImageType(ascii("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(sniffImageType(ascii("<svg xmlns='x'/>"))).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
  });
});

describe("formatMeasure", () => {
  it.each([
    [1000, "each", "en", "1 each"],
    [22_000, "each", "es", "22 unidades"],
    [1000, "each", "es", "1 unidad"],
    [500, "hour", "en", "0.5 hours"],
    [1000, "hour", "en", "1 hour"],
    [46_500, "sq_ft", "es", "46.5 pies²"],
    [280_000, "sq_ft", "en", "280 sq ft"],
    [2000, "linear_ft", "es", "2 pies lineales"],
  ] as const)("writes %d of %s in %s as %s", (thousandths, unit, locale, text) => {
    expect(formatMeasure(thousandths, unit, locale)).toBe(text);
  });
});
