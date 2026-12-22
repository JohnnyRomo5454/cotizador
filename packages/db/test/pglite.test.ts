import { openPglite } from "../src/index.ts";
import { isolationSuite } from "./isolation-suite.ts";
import { repositorySuite } from "./repository-suite.ts";

repositorySuite("PGlite", () => openPglite());
isolationSuite("PGlite", () => openPglite());
