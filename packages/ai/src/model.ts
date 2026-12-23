import type { ImageType, Locale, Unit } from "@ai-quotes/domain";
import { z } from "zod";

/** A price list item as a model sees it. There is no field for a price or a cost. */
export interface CatalogEntry {
  /** Short name for this request only, such as `i12`. Real ids are never sent. */
  readonly ref: string;
  readonly name: string;
  readonly unit: Unit;
  readonly category: string;
  readonly description: string;
}

export interface DraftPhoto {
  readonly type: ImageType;
  readonly bytes: Uint8Array;
}

/** Everything a model receives. Amounts of money are removed from every text before. */
export interface DraftRequest {
  /** Language for the reasons and questions. */
  readonly locale: Locale;
  /** What the contractor wrote or dictated. */
  readonly job: string;
  readonly catalog: readonly CatalogEntry[];
  readonly photos: readonly DraftPhoto[];
}

const size = z.number().nullable();

/**
 * What a model must answer. It reports the measures it read and never the
 * result: areas and lengths are worked out by code.
 */
export const rawLineSchema = z.object({
  /** `ref` of the item, or `null` when the work is not in the list. */
  item: z.string().nullable(),
  description: z.string(),
  /** The unit the contractor used for the measure. */
  unit: z.enum(["hour", "each", "sq_ft", "sq_m", "linear_ft", "lump_sum"]),
  measure: z.enum(["amount", "area", "perimeter", "walls", "not_stated"]),
  amount: size,
  length: size,
  width: size,
  height: size,
  /** How many equal rooms or pieces have that measure. */
  count: size,
  /** The contractor's own words that ask for this work, or `null` when it was only seen in a photo. */
  evidence: z.string().nullable(),
  reason: z.string(),
});
export type RawLine = z.infer<typeof rawLineSchema>;

export const rawProposalSchema = z.object({
  lines: z.array(rawLineSchema),
  /** What is still needed to finish the quote. */
  questions: z.array(z.string()),
});
export type RawProposal = z.infer<typeof rawProposalSchema>;

export interface ModelUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** Millionths of a dollar. */
  readonly costMicros: number;
}

export interface ModelAnswer {
  /** Whatever the model said, unchecked. Shape, ids and numbers are all verified afterwards. */
  readonly output: unknown;
  readonly usage: ModelUsage;
}

export type ModelFailure =
  /** The service could not be reached, is overloaded or refused the credentials. */
  | "unavailable"
  /** It answered, but with nothing that can be used. */
  | "unusable_answer";

export class ModelError extends Error {
  readonly reason: ModelFailure;
  /** What the failed call used, or `null` when nobody knows. */
  readonly usage: ModelUsage | null;
  constructor(reason: ModelFailure, usage: ModelUsage | null) {
    super(reason);
    this.name = "ModelError";
    this.reason = reason;
    this.usage = usage;
  }
}

/** The port every model is behind. The rest of the product does not know which one is used. */
export interface DraftModel {
  /** Recorded with each call. */
  readonly id: string;
  /** `demo` follows fixed rules and is always presented as such. */
  readonly kind: "demo" | "live";
  readonly seesPhotos: boolean;
  /** The most one call can cost, in millionths of a dollar, to reserve it beforehand. */
  maxCostMicros(request: DraftRequest): number;
  /** @throws {ModelError} for any expected failure. */
  propose(request: DraftRequest, signal: AbortSignal): Promise<ModelAnswer>;
}
