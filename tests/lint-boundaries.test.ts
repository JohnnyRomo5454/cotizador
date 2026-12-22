import path from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const eslint = new ESLint({ cwd: root });

/** Lints text as if it were the content of an existing file, with the real configuration. */
async function boundaryErrors(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  return (result?.messages ?? [])
    .filter((message) => message.ruleId === "local/workspace-boundaries" && message.severity === 2)
    .map((message) => message.messageId ?? "");
}

const API = "packages/api/src/index.ts";
const DOMAIN = "packages/domain/src/index.ts";

describe("dependency rule", { timeout: 60_000 }, () => {
  it.each([
    [API, 'import fs from "node:fs";', "node"],
    [API, 'import { join } from "path";', "node"],
    [API, 'import { readFile } from "fs/promises";', "node"],
    [API, 'export { join } from "node:path";', "node"],
    [API, 'export * from "node:path";', "node"],
    [API, 'export const load = () => import("node:fs");', "node"],
    [API, 'export type Stats = import("node:fs").Stats;', "node"],
    [API, "export const load = (name: string) => import(name);", "dynamic"],
    [API, 'import "@ai-quotes/server";', "workspace"],
    [API, 'import "../../../apps/server/src/server.ts";', "relative"],
    ["packages/api/test/app.test.ts", 'import "node:fs";', "node"],
    [DOMAIN, 'import "@ai-quotes/db";', "workspace"],
    [DOMAIN, 'import "../../db/src/index.ts";', "relative"],
    [DOMAIN, 'import "hono";', "external"],
    ["packages/db/src/index.ts", 'import "@ai-quotes/ai";', "workspace"],
    ["packages/ai/src/index.ts", 'import "@ai-quotes/api";', "workspace"],
    ["packages/adapters/src/index.ts", 'import "@ai-quotes/db";', "workspace"],
    ["apps/web/src/main.tsx", 'import "@ai-quotes/server";', "workspace"],
    ["apps/web/src/main.tsx", 'import "node:fs";', "node"],
  ])("%s refuses %s", async (file, code, expected) => {
    expect(await boundaryErrors(file, code)).toEqual([expected]);
  });

  it.each([
    [API, 'import "@ai-quotes/domain"; import "@ai-quotes/db"; import "hono"; import "./app.ts";'],
    [DOMAIN, 'import "zod"; import "./pricing.ts";'],
    ["apps/web/src/main.tsx", 'import "@ai-quotes/api"; import "./style.css";'],
    ["apps/server/src/main.ts", 'import "@ai-quotes/api"; import "node:fs";'],
  ])("%s accepts %s", async (file, code) => {
    expect(await boundaryErrors(file, code)).toEqual([]);
  });
});
