import { ModelError, type DraftModel, type ModelUsage } from "./model.ts";
import { checkProposal, type DraftProposal } from "./proposal.ts";
import type { PreparedRequest } from "./request.ts";

/** Asks the model for a draft and checks everything it says. */
export async function proposeDraft(
  model: DraftModel,
  prepared: PreparedRequest,
  signal: AbortSignal,
): Promise<{ readonly proposal: DraftProposal; readonly usage: ModelUsage }> {
  const { output, usage } = await model.propose(prepared.request, signal);
  try {
    return { proposal: checkProposal(output, prepared), usage };
  } catch (error) {
    // The answer was useless, but it was charged all the same.
    if (error instanceof ModelError) throw new ModelError(error.reason, usage);
    throw error;
  }
}
