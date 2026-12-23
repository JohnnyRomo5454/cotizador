import { jobTextSchema, ModelError, prepareRequest, proposeDraft, type DraftPhoto, type DraftProposal } from "@ai-quotes/ai";
import {
  finishAiCall,
  getAiUsage,
  listActivePriceItems,
  listAiCalls,
  listAttachments,
  lockDraft,
  startAiCall,
  type AiCall,
  type Attachment,
  type PriceItem,
} from "@ai-quotes/db";
import { IMAGE_TYPES, localeSchema, quantityCheckSchema, unitSchema } from "@ai-quotes/domain";
import { Hono } from "hono";
import { z } from "zod";
import { inCompany, readBody, readParam, requires, type AppContext, type AppDependencies, type AppEnv } from "../context.ts";
import { ApiError } from "../errors.ts";
import { can } from "../permissions.ts";
import { withoutCost } from "../views.ts";

/** The newest ones. More would make each draft slower and more expensive. */
const MAX_PHOTOS_READ = 5;
const DEADLINE_MS = 90_000;
/** After this, a call that never ended is given up: the server probably stopped in the middle. */
const ABANDONED_MS = 5 * 60_000;
const CALLS_SHOWN = 20;

const draftBody = z.strictObject({
  /** Chosen by the caller, so that a request that is repeated is answered once and charged once. */
  requestId: z.uuid(),
  job: jobTextSchema,
  /** Language of the reasons and questions. */
  locale: localeSchema,
});

/** What is stored of an answer. Prices are not part of it: they are read from the list each time. */
const storedDraftSchema = z.object({
  lines: z.array(
    z.object({
      id: z.uuid(),
      priceItemId: z.uuid().nullable(),
      description: z.string(),
      unit: unitSchema,
      quantityThousandths: z.int(),
      quantityCheck: quantityCheckSchema.nullable(),
      reason: z.string(),
    }),
  ),
  questions: z.array(z.string()),
});
type StoredDraft = z.infer<typeof storedDraftSchema>;

/** A proposal for the contractor to review. Nothing is written in the quote until it is saved. */
export interface ProposedDraft {
  readonly lines: readonly (StoredDraft["lines"][number] & {
    readonly unitPriceCents: number | null;
    /** Only for those who may see costs. */
    readonly unitCostCents?: number | null;
  })[];
  readonly questions: readonly string[];
}

const unavailable = () =>
  new ApiError(503, "ai_unavailable", "The assistant is not available right now. You can write the quote by hand.");
const failed = () =>
  new ApiError(502, "ai_failed", "The assistant could not prepare a draft. Try again or write the quote by hand.");

function withListPrices(draft: StoredDraft, items: readonly PriceItem[], showCosts: boolean): ProposedDraft {
  const byId = new Map(items.map((item) => [item.id, item]));
  return {
    questions: draft.questions,
    lines: draft.lines.map((line) => {
      const item = line.priceItemId === null ? undefined : byId.get(line.priceItemId);
      const priced = {
        ...line,
        priceItemId: item?.id ?? null,
        unitPriceCents: item?.unitPriceCents ?? null,
        unitCostCents: item?.unitCostCents ?? null,
      };
      return showCosts ? priced : withoutCost(priced);
    }),
  };
}

function storedDraft(proposal: DraftProposal, newId: () => string): StoredDraft {
  return {
    questions: [...proposal.questions],
    lines: proposal.lines.map(({ item, ...line }) => ({ id: newId(), priceItemId: item?.id ?? null, ...line })),
  };
}

/** The answer to a request that was already made. */
function repeated(call: AiCall, now: Date): StoredDraft {
  if (call.status === "succeeded") return storedDraftSchema.parse(call.result);
  if (call.status === "started" && now.getTime() - call.startedAt.getTime() < ABANDONED_MS) {
    throw new ApiError(409, "ai_in_progress", "The assistant is still working on this.");
  }
  throw failed();
}

async function readPhotos(deps: AppDependencies, attachments: readonly Attachment[]): Promise<DraftPhoto[]> {
  const photos: DraftPhoto[] = [];
  for (const file of attachments.slice(-MAX_PHOTOS_READ)) {
    const bytes = await deps.files.get(file.storageKey);
    const type = IMAGE_TYPES.find((each) => each === file.contentType);
    if (bytes !== null && type !== undefined) photos.push({ type, bytes });
  }
  return photos;
}

/**
 * Prepares a draft from what the contractor wrote. The quote itself is not
 * touched: the lines go back to the editor, where a person reviews them.
 *
 * The database is never held while the model works.
 */
export async function draftWithAssistant(deps: AppDependencies, c: AppContext): Promise<ProposedDraft> {
  const quoteId = readParam(c, "id", z.uuid());
  const { requestId, job, locale } = await readBody(c, draftBody);
  const showCosts = can(c.get("session").user.role, "costs:read");
  if (deps.assistant === null) throw unavailable();
  const { model, limits } = deps.assistant;

  const { items, attachments } = await inCompany(deps, c, async (tx) => {
    await lockDraft(tx, quoteId);
    return {
      items: await listActivePriceItems(tx),
      attachments: model.seesPhotos ? await listAttachments(tx, quoteId) : [],
    };
  });
  const prepared = prepareRequest({ locale, job, items, photos: await readPhotos(deps, attachments) });

  const earlier = await inCompany(deps, c, (tx) =>
    startAiCall(
      tx,
      {
        id: requestId,
        quoteId,
        userId: c.get("session").user.id,
        model: model.id,
        reserveMicros: model.maxCostMicros(prepared.request),
        now: deps.now(),
      },
      limits,
    ),
  );
  if (earlier !== null) return withListPrices(repeated(earlier, deps.now()), items, showCosts);

  try {
    const { proposal, usage } = await proposeDraft(model, prepared, AbortSignal.timeout(DEADLINE_MS));
    const result = storedDraft(proposal, deps.newId);
    await inCompany(deps, c, (tx) =>
      finishAiCall(tx, requestId, { status: "succeeded", ...usage, result, now: deps.now() }),
    );
    return withListPrices(result, items, showCosts);
  } catch (error) {
    const usage = error instanceof ModelError ? error.usage : null;
    await inCompany(deps, c, (tx) =>
      finishAiCall(tx, requestId, {
        status: "failed",
        inputTokens: usage?.inputTokens ?? 0,
        outputTokens: usage?.outputTokens ?? 0,
        costMicros: usage?.costMicros ?? null,
        result: null,
        now: deps.now(),
      }),
    );
    if (!(error instanceof ModelError)) throw error;
    throw error.reason === "unavailable" ? unavailable() : failed();
  }
}

/** `null` when quotes are written by hand. */
export type AssistantStatus = {
  /** A demo follows fixed rules, and the interface says so. */
  readonly kind: "demo" | "live";
  readonly photosRead: number;
} | null;

export function assistantRoutes(deps: AppDependencies) {
  const routes = new Hono<AppEnv>();

  routes.get("/", requires("ai:use"), (c) => {
    const model = deps.assistant?.model;
    const assistant: AssistantStatus =
      model === undefined ? null : { kind: model.kind, photosRead: model.seesPhotos ? MAX_PHOTOS_READ : 0 };
    return c.json({ assistant });
  });

  // Limits, spending and every call: the owner pays for them.
  routes.get("/usage", requires("ai:usage"), async (c) => c.json(await readUsage(deps, c)));

  return routes;
}

async function readUsage(deps: AppDependencies, c: AppContext) {
  return inCompany(deps, c, async (tx) => ({
    limits: deps.assistant?.limits ?? null,
    used: await getAiUsage(tx, deps.now()),
    calls: await listAiCalls(tx, CALLS_SHOWN),
  }));
}
export type AssistantUsage = Awaited<ReturnType<typeof readUsage>>;
