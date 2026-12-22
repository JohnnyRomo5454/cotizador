import type { QuoteIssue } from "./pricing.ts";
import { isPastValidity, lastValidDate } from "./validity.ts";

export const QUOTE_STATUSES = [
  "draft",
  "sent",
  "viewed",
  "accepted",
  "declined",
  "expired",
] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export interface QuoteState {
  readonly status: QuoteStatus;
  /** Starts at 1. A sent version is frozen; changing it creates the next one. */
  readonly version: number;
  /** Last valid date of the sent version, or `null` while it is a draft. */
  readonly validUntil: string | null;
}

/** Every event names the version it is about, so a late one cannot hit a newer version. */
interface EventBase {
  readonly version: number;
  /** Today's date in the company's time zone. */
  readonly today: string;
}

export type QuoteEvent =
  | (EventBase & {
      readonly type: "send";
      readonly validityDays: number;
      /** Taken from `calculateQuote`. Sending is refused unless it is empty. */
      readonly issues: readonly QuoteIssue[];
    })
  | (EventBase & { readonly type: "view" | "accept" | "decline" | "expire" | "revise" });
export type QuoteEventType = QuoteEvent["type"];

export type RejectionReason =
  /** The event is about a version that is not the current one. */
  | "stale_version"
  /** The current status does not allow the event. */
  | "not_allowed"
  /** The quote still has issues to fix. */
  | "has_issues"
  /** The last valid date has passed. */
  | "past_validity"
  /** The last valid date has not passed yet. */
  | "still_valid";

export type TransitionResult =
  | { readonly outcome: "changed"; readonly state: QuoteState }
  /** The event already happened. Answer as a success and do nothing again. */
  | { readonly outcome: "unchanged"; readonly state: QuoteState }
  | { readonly outcome: "rejected"; readonly reason: RejectionReason };

const ALLOWED_FROM: Readonly<Record<QuoteEventType, readonly QuoteStatus[]>> = {
  send: ["draft"],
  view: ["sent"],
  accept: ["viewed"],
  decline: ["viewed"],
  expire: ["sent", "viewed"],
  revise: ["sent", "viewed"],
};

/** Statuses that prove the event already took effect on this version. */
const ALREADY_DONE_IN: Readonly<Record<QuoteEventType, readonly QuoteStatus[]>> = {
  send: ["sent", "viewed", "accepted", "declined", "expired"],
  view: ["viewed", "accepted", "declined"],
  accept: ["accepted"],
  decline: ["declined"],
  expire: ["expired"],
  // A repeated revision names the old version, so it is reported as stale instead.
  revise: [],
};

function rejected(reason: RejectionReason): TransitionResult {
  return { outcome: "rejected", reason };
}

/** Decides what an event does to a quote. Pure: the caller stores the result. */
export function transition(state: QuoteState, event: QuoteEvent): TransitionResult {
  if (event.version !== state.version) return rejected("stale_version");
  if (ALREADY_DONE_IN[event.type].includes(state.status)) return { outcome: "unchanged", state };
  if (!ALLOWED_FROM[event.type].includes(state.status)) return rejected("not_allowed");

  const isPast = state.validUntil !== null && isPastValidity(state.validUntil, event.today);
  const moveTo = (status: QuoteStatus): TransitionResult => ({
    outcome: "changed",
    state: { ...state, status },
  });

  switch (event.type) {
    case "send":
      if (event.issues.length > 0) return rejected("has_issues");
      return {
        outcome: "changed",
        state: {
          ...state,
          status: "sent",
          validUntil: lastValidDate(event.today, event.validityDays),
        },
      };
    case "view":
      return isPast ? rejected("past_validity") : moveTo("viewed");
    case "accept":
      return isPast ? rejected("past_validity") : moveTo("accepted");
    case "decline":
      return isPast ? rejected("past_validity") : moveTo("declined");
    case "expire":
      return isPast ? moveTo("expired") : rejected("still_valid");
    case "revise":
      return {
        outcome: "changed",
        state: { status: "draft", version: state.version + 1, validUntil: null },
      };
  }
}
