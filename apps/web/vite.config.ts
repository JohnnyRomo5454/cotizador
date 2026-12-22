import { defineConfig } from "vite";

export default defineConfig({
  // Relative URLs, so the build also works under a GitHub Pages project path.
  base: "./",
  // PGlite loads its own WebAssembly and data files.
  // https://pglite.dev/docs/bundler-support#vite
  optimizeDeps: { exclude: ["@electric-sql/pglite"] },
  worker: { format: "es" },
});
