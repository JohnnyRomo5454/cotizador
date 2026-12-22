import { describe, expect, it } from "vitest";
import { calendarDateIn, isPastValidity, lastValidDate } from "../src/index.ts";

describe("calendarDateIn", () => {
  it("uses the company's calendar, not UTC", () => {
    const instant = new Date("2026-03-01T03:30:00Z");
    expect(calendarDateIn("America/New_York", instant)).toBe("2026-02-28");
    expect(calendarDateIn("UTC", instant)).toBe("2026-03-01");
    expect(calendarDateIn("Asia/Tokyo", new Date("2026-12-31T15:00:00Z"))).toBe("2027-01-01");
  });

  it("rejects an unknown time zone", () => {
    expect(() => calendarDateIn("Mars/Base", new Date(0))).toThrow(RangeError);
  });
});

describe("lastValidDate", () => {
  it.each([
    ["2026-01-31", 1, "2026-02-01"],
    ["2026-12-15", 30, "2027-01-14"],
    ["2028-02-28", 1, "2028-02-29"],
    ["2026-03-07", 2, "2026-03-09"], // across a US clock change
  ])("%s plus %s days is %s", (sentOn, days, expected) => {
    expect(lastValidDate(sentOn, days)).toBe(expected);
  });

  it.each([0, -1, 1.5, 366])("rejects a validity of %s days", (days) => {
    expect(() => lastValidDate("2026-01-01", days)).toThrow();
  });

  it("rejects a date that does not exist", () => {
    expect(() => lastValidDate("2026-02-30", 1)).toThrow();
  });
});

describe("isPastValidity", () => {
  it("includes the whole last day", () => {
    expect(isPastValidity("2026-05-10", "2026-05-09")).toBe(false);
    expect(isPastValidity("2026-05-10", "2026-05-10")).toBe(false);
    expect(isPastValidity("2026-05-10", "2026-05-11")).toBe(true);
  });
});
