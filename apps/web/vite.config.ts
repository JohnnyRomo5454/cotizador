import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  // Relative URLs, so the build also works under a GitHub Pages project path.
  base: "./",
  // PGlite loads its own WebAssembly and data files.
  // https://pglite.dev/docs/bundler-support#vite
  optimizeDeps: { exclude: ["@electric-sql/pglite"] },
  worker: { format: "es" },
  // The app, and a technical page that proves the backend runs in the browser and
  // that the browser tests use. What gets published (PUBLISH=1) is the app alone.
  build: {
    rolldownOptions: {
      input: process.env["PUBLISH"] === "1" ? [page("index.html")] : [page("index.html"), page("backend-check.html")],
    },
  },
});
