import { DataError, TransitionError, type DataErrorCode } from "@ai-quotes/db";
import { AmountTooLargeError, UnknownOptionError, type RejectionReason } from "@ai-quotes/domain";
import type { z } from "zod";

type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 502 | 503;

export interface ErrorBody {
  readonly error: {
    /** Stable, for the interface to translate. */
    readonly code: string;
    /** Plain English, safe to show. */
    readonly message: string;
    /** Which inputs to fix, when the problem is in the input. */
    readonly fields?: readonly { readonly path: string; readonly code: string }[];
  };
}

/** An expected failure that a handler can throw to answer the request. */
export class ApiError extends Error {
  readonly status: ErrorStatus;
  readonly body: ErrorBody;
  constructor(status: ErrorStatus, code: string, message: string, fields?: ErrorBody["error"]["fields"]) {
    super(code);
    this.name = "ApiError";
    this.status = status;
    this.body = { error: { code, message, ...(fields === undefined ? {} : { fields }) } };
  }
}

export function invalidInput(error: z.ZodError): ApiError {
  const fields = error.issues.map((issue) => ({ path: issue.path.join("."), code: issue.code }));
  return new ApiError(400, "invalid_input", "Some of the information is missing or not valid.", fields);
}

const DATA_ERRORS: Readonly<Record<DataErrorCode, readonly [ErrorStatus, string]>> = {
  not_found: [404, "We could not find that."],
  changed_by_someone_else: [409, "Someone else changed this. Reload to see the latest version."],
  currency_in_use: [409, "The currency is chosen before the first quote, because amounts are not converted."],
  duplicate_price_item: [409, "Your price list already has an item with that name and unit."],
  customer_archived: [409, "This customer is archived. Restore the customer first."],
  price_item_archived: [409, "One of the price list items is archived. Restore it or choose another."],
  quote_not_editable: [409, "This quote was already sent. Create a new version to change it."],
  too_many_attachments: [422, "This quote already has as many photos as it can hold."],
  attachment_conflict: [409, "That photo could not be saved. Please try adding it again."],
  import_has_errors: [422, "Some rows have errors. Fix them or choose to skip them."],
  quote_not_sent: [409, "This quote has not been sent yet."],
  already_accepted: [409, "This quote was already accepted."],
  total_changed: [409, "The total is not the one you saw. Check it and try again."],
  version_altered: [409, "This quote does not match what was sent. Please contact the company."],
  too_many_questions: [422, "This quote already has as many questions as it can hold."],
  already_answered: [409, "This question was already answered."],
  ai_limit_reached: [429, "Your company reached its limit for the assistant. You can keep writing the quote by hand."],
  ai_call_conflict: [409, "That request belongs to another quote. Please try again."],
};

const TRANSITION_ERRORS: Readonly<Record<RejectionReason, readonly [ErrorStatus, string]>> = {
  stale_version: [409, "There is a newer version of this quote."],
  not_allowed: [409, "The quote is not in a state that allows this."],
  has_issues: [422, "The quote still has something to fix before it can be sent."],
  past_validity: [409, "This quote has expired."],
  still_valid: [409, "This quote has not expired yet."],
};

/** Turns an expected failure into an answer. Returns `null` for anything unexpected. */
export function toApiError(error: unknown): ApiError | null {
  if (error instanceof ApiError) return error;
  if (error instanceof DataError) {
    const [status, message] = DATA_ERRORS[error.code];
    return new ApiError(status, error.code, message);
  }
  if (error instanceof TransitionError) {
    const [status, message] = TRANSITION_ERRORS[error.reason];
    return new ApiError(status, error.reason, message);
  }
  if (error instanceof AmountTooLargeError) {
    return new ApiError(422, error.code, "The amounts are too large to calculate.");
  }
  if (error instanceof UnknownOptionError) {
    return new ApiError(422, error.code, "One of the items you chose is not optional in this quote.");
  }
  return null;
}
