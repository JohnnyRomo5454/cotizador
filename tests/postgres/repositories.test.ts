import { aiCallsSuite } from "../../packages/db/test/ai-calls-suite.ts";
import { answersSuite } from "../../packages/db/test/answers-suite.ts";
import { isolationSuite } from "../../packages/db/test/isolation-suite.ts";
import { repositorySuite } from "../../packages/db/test/repository-suite.ts";
import { openFreshDatabase } from "./database.ts";

repositorySuite("PostgreSQL", openFreshDatabase);
isolationSuite("PostgreSQL", openFreshDatabase);
aiCallsSuite("PostgreSQL", openFreshDatabase);
answersSuite("PostgreSQL", openFreshDatabase);
