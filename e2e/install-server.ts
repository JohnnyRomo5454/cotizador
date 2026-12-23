/**
 * A real install for the browser tests: sign-in with a password, the server's
 * headers and limits, over PGlite so that no PostgreSQL server is needed. The
 * PostgreSQL side is tested in tests/postgres.
 */
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openPglite, migrate } from "../packages/db/src/index.ts";
import { readConfig } from "../apps/server/src/config.ts";
import { serveInstall } from "../apps/server/src/install.ts";
import { runSetup } from "../apps/server/src/setup.ts";
import { webFiles } from "../apps/server/src/web-files.ts";

const folder = await mkdtemp(join(tmpdir(), "ai-quotes-e2e-"));
const config = readConfig({
  DATABASE_URL: "postgres://unused.example.test/unused",
  FILES_DIR: join(folder, "files"),
  PUBLIC_URL: `http://127.0.0.1:${process.env["PORT"] ?? "0"}`,
  PORT: process.env["PORT"],
});
const database = await openPglite();
await migrate(database);
const context = {
  database,
  password: () => Promise.resolve("correct horse battery"),
  newId: () => crypto.randomUUID(),
  randomBytes: (length: number) => crypto.getRandomValues(new Uint8Array(length)),
};
await runSetup(
  ["create-company", "--name", "Test Roofing", "--time-zone", "America/Chicago", "--owner", "Jo", "--email", "owner@example.test"],
  context,
);
await serveInstall(config, database, await webFiles(config.WEB_DIR), console);
