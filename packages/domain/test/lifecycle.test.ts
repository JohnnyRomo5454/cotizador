import { describe, expect, it } from "vitest";
import {
  calculateQuote,
  QUOTE_STATUSES,
  transition,
  type QuoteEvent,
  type QuoteEventType,
  type QuoteState,
  type QuoteStatus,
} from "../src/index.ts";
import { line, quote } from "./fixtures.ts";

const LAST_DAY = "2026-05-10";
const NEXT_DAY = "2026-05-11";

function state(status: QuoteStatus, version = 1): QuoteState {
  return { status, version, validUntil: status === "draft" ? null : LAST_DAY };
}

function event(type: QuoteEventType, overrides: { version?: number; today?: string } = {}): QuoteEvent {
  const base = { version: 1, today: type === "expire" ? NEXT_DAY : LAST_DAY, ...overrides };
  return type === "send" ? { ...base, type, validityDays: 30, issues: [] } : { ...base, type };
}

type Expected = QuoteStatus | "unchanged" | "not_allowed";

/** Every status crossed with every event. The compiler requires all 36 cells. */
const matrix: Record<QuoteStatus, Record<QuoteEventType, Expected>> = {
  draft: {
    send: "sent",
    view: "not_allowed",
    accept: "not_allowed",
    decline: "not_allowed",
    expire: "not_allowed",
    revise: "not_allowed",
  },
  sent: {
    send: "unchanged",
    view: "viewed",
    accept: "not_allowed",
    decline: "not_allowed",
    expire: "expired",
    revise: "draft",
  },
  viewed: {
    send: "unchanged",
    view: "unchanged",
    accept: "accepted",
    decline: "declined",
    expire: "expired",
    revise: "draft",
  },
  accepted: {
    send: "unchanged",
    view: "unchanged",
    accept: "unchanged",
    decline: "not_allowed",
    expire: "not_allowed",
    revise: "not_allowed",
  },
  declined: {
    send: "unchanged",
    view: "unchanged",
    accept: "not_allowed",
    decline: "unchanged",
    expire: "not_allowed",
    revise: "not_allowed",
  },
  expired: {
    send: "unchanged",
    view: "not_allowed",
    accept: "not_allowed",
    decline: "not_allowed",
    expire: "unchanged",
    revise: "not_allowed",
  },
};

const cells = QUOTE_STATUSES.flatMap((from) =>
  (Object.entries(matrix[from]) as [QuoteEventType, Expected][]).map(
    ([type, expected]) => [from, type, expected] as const,
  ),
);

describe("transition", () => {
  it("covers every combination", () => {
    expect(cells).toHaveLength(36);
  });

  it.each(cells)("%s + %s → %s", (from, type, expected) => {
    const before = state(from);
    const result = transition(before, event(type));
    if (expected === "not_allowed") {
      expect(result).toEqual({ outcome: "rejected", reason: "not_allowed" });
    } else if (expected === "unchanged") {
      expect(result).toEqual({ outcome: "unchanged", state: before });
    } else {
      expect(result).toMatchObject({ outcome: "changed", state: { status: expected } });
    }
  });

  it("sets the last valid date when sending", () => {
    expect(transition(state("draft"), event("send", { today: "2026-04-10" }))).toEqual({
      outcome: "changed",
      state: { status: "sent", version: 1, validUntil: "2026-05-10" },
    });
  });

  it("refuses to send a quote that has a line without price", () => {
    const { issues } = calculateQuote(quote({ lines: [line({ unitPriceCents: null })] }));
    const send: QuoteEvent = { type: "send", version: 1, today: LAST_DAY, validityDays: 30, issues };
    expect(transition(state("draft"), send)).toEqual({ outcome: "rejected", reason: "has_issues" });
  });

  it("starts a new version when revising", () => {
    expect(transition(state("viewed", 3), event("revise", { version: 3 }))).toEqual({
      outcome: "changed",
      state: { status: "draft", version: 4, validUntil: null },
    });
  });

  it.each(["send", "view", "accept", "decline", "expire", "revise"] as const)(
    "refuses to %s an old version",
    (type) => {
      for (const status of QUOTE_STATUSES) {
        expect(transition(state(status, 2), event(type, { version: 1 }))).toEqual({
          outcome: "rejected",
          reason: "stale_version",
        });
      }
    },
  );

  it.each(["view", "accept", "decline"] as const)(
    "refuses to %s the day after the last valid date",
    (type) => {
      const from = state(type === "view" ? "sent" : "viewed");
      expect(transition(from, event(type, { today: LAST_DAY })).outcome).toBe("changed");
      expect(transition(from, event(type, { today: NEXT_DAY }))).toEqual({
        outcome: "rejected",
        reason: "past_validity",
      });
    },
  );

  it("does not expire a quote on its last valid day", () => {
    expect(transition(state("sent"), event("expire", { today: LAST_DAY }))).toEqual({
      outcome: "rejected",
      reason: "still_valid",
    });
  });

  it("answers a repeated acceptance as a success even after the quote would have expired", () => {
    const accepted = state("accepted");
    expect(transition(accepted, event("accept", { today: "2027-01-01" }))).toEqual({
      outcome: "unchanged",
      state: accepted,
    });
  });
});
