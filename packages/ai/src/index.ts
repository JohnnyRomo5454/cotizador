/**
 * Drafts a quote from what a contractor says: the port every model is behind,
 * what a model may see, and the checks on everything it answers.
 *
 * The adapter for the live model is in `@ai-quotes/ai/claude`, apart so that
 * the browser demo does not download it.
 */
export { demoModel } from "./demo-model.ts";
export { proposeDraft } from "./draft.ts";
export { hideMoney } from "./money-text.ts";
export {
  ModelError,
  rawProposalSchema,
  type CatalogEntry,
  type DraftModel,
  type DraftPhoto,
  type DraftRequest,
  type ModelAnswer,
  type ModelUsage,
  type RawLine,
  type RawProposal,
} from "./model.ts";
export { checkProposal, type DraftProposal, type ProposedLine } from "./proposal.ts";
export { jobTextSchema, MAX_JOB_LENGTH, prepareRequest, type ListItem, type PreparedRequest } from "./request.ts";
export { SAMPLE_JOBS, type SampleJob } from "./samples.ts";
