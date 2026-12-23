import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/web/test/**/*.test.ts", "tests/**/*.test.ts", "evals/**/*.test.ts"],
    // They need a PostgreSQL server: `npm run test:postgres`.
    exclude: ["tests/postgres/**"],
  },
});
