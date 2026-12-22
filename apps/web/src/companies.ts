import { tenantIdSchema } from "@ai-quotes/domain";

/** A second sample company, to check that neither one sees the other. */
export const SECOND_COMPANY = tenantIdSchema.parse("de300000-0000-4000-8000-000000000002");
