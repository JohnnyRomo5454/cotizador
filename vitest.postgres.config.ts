import { defineConfig } from "vitest/config";

/** The same database behavior, and the server, against a real PostgreSQL. */
export default defineConfig({
  test: {
    include: ["tests/postgres/**/*.test.ts"],
    // Roles belong to the whole PostgreSQL server, so two files must not create them at once.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
