import { openPglite } from "../src/index.ts";
import { aiCallsSuite } from "./ai-calls-suite.ts";
import { answersSuite } from "./answers-suite.ts";
import { isolationSuite } from "./isolation-suite.ts";
import { repositorySuite } from "./repository-suite.ts";

repositorySuite("PGlite", () => openPglite());
isolationSuite("PGlite", () => openPglite());
aiCallsSuite("PGlite", () => openPglite());
answersSuite("PGlite", () => openPglite());
