import type { RejectionReason } from "@ai-quotes/domain";

export type DataErrorCode =
  | "not_found"
  /** Someone else saved first. Reload and try again. */
  | "changed_by_someone_else"
  /** There are quotes in the currency the company has, and amounts are never converted. */
  | "currency_in_use"
  /** An active price item with that name and unit exists. */
  | "duplicate_price_item"
  | "customer_archived"
  | "price_item_archived"
  /** Only drafts can be edited. */
  | "quote_not_editable"
  /** Only a version that was sent has a link, a PDF or an answer. */
  | "quote_not_sent"
  /** Accepted before, by someone else or with other optional lines. */
  | "already_accepted"
  /** The total the customer saw is not the one the server calculates. */
  | "total_changed"
  /** What is stored is no longer what was sent. */
  | "version_altered"
  | "too_many_questions"
  /** The question has another answer already. */
  | "already_answered"
  | "too_many_attachments"
  /** The id already names a file of another quote. */
  | "attachment_conflict"
  /** The import has rows with errors and skipping them was not requested. */
  | "import_has_errors"
  /** The company used up its calls for the day or its budget for the month. */
  | "ai_limit_reached"
  /** The id already names a call for another quote. */
  | "ai_call_conflict";

/** An expected failure with a stable code. Anything else is a bug. */
export class DataError extends Error {
  readonly code: DataErrorCode;
  constructor(code: DataErrorCode) {
    super(code);
    this.name = "DataError";
    this.code = code;
  }
}

/** The quote lifecycle does not allow the change. */
export class TransitionError extends Error {
  readonly reason: RejectionReason;
  constructor(reason: RejectionReason) {
    super(reason);
    this.name = "TransitionError";
    this.reason = reason;
  }
}
