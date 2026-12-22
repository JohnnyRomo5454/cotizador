import { builtinModules } from "node:module";
import path from "node:path";

/**
 * Enforces the dependency rule in docs/architecture.md:
 * domain ← db, ai, adapters ← api ← apps.
 *
 * `workspaces`: which workspaces each one may import.
 * `browserSafe`: code that also runs in the browser, so no Node built-ins.
 * `external`: third-party packages allowed; omitted means any.
 */
const RULES = {
  "packages/domain": { workspaces: [], browserSafe: true, external: ["zod"] },
  "packages/db": { workspaces: ["packages/domain"], browserSafe: true },
  "packages/ai": { workspaces: ["packages/domain"], browserSafe: true },
  "packages/adapters": { workspaces: ["packages/domain"], browserSafe: false },
  "packages/api": {
    workspaces: ["packages/domain", "packages/db", "packages/ai", "packages/adapters"],
    browserSafe: true,
  },
  "apps/web": { workspaces: "packages", browserSafe: true },
  "apps/server": { workspaces: "packages", browserSafe: false },
};

const SCOPE = "@ai-quotes/";
const APPS = ["web", "server"];
const nodeModules = new Set(builtinModules);

/** @param {string} source */
function packageName(source) {
  return source
    .split("/")
    .slice(0, source.startsWith("@") ? 2 : 1)
    .join("/");
}

/** @type {import("eslint").Rule.RuleModule} */
export const workspaceBoundaries = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      workspace: "{{from}} must not import {{to}}. See the dependency rule in docs/architecture.md.",
      relative: "Import {{to}} by its package name, not by a relative path.",
      node: "{{from}} also runs in the browser, so it must not import the Node module '{{source}}'.",
      external: "{{from}} may only depend on: {{allowed}}.",
      dynamic: "Use a plain string here, so the dependency rule can be checked.",
    },
  },
  create(context) {
    const root = context.cwd;
    /** @param {string} file */
    const workspaceOf = (file) =>
      path.relative(root, file).split(path.sep).slice(0, 2).join("/");
    const from = workspaceOf(context.filename);
    const isSource = context.filename.startsWith(path.join(root, from, "src") + path.sep);
    const rule = RULES[/** @type {keyof typeof RULES} */ (from)];
    if (rule === undefined) return {};

    /** @param {import("estree").Node} node @param {unknown} source */
    const check = (node, source) => {
      if (typeof source !== "string") {
        context.report({ node, messageId: "dynamic" });
        return;
      }
      if (source.startsWith(".") || source.startsWith("/")) {
        const to = workspaceOf(path.resolve(path.dirname(context.filename), source));
        if (to !== from) context.report({ node, messageId: "relative", data: { to } });
        return;
      }
      const name = packageName(source);
      if (name.startsWith(SCOPE)) {
        const short = name.slice(SCOPE.length);
        const to = `${APPS.includes(short) ? "apps" : "packages"}/${short}`;
        const allowed =
          to === from ||
          (rule.workspaces === "packages" ? to.startsWith("packages/") : rule.workspaces.includes(to));
        if (!allowed) context.report({ node, messageId: "workspace", data: { from, to } });
        return;
      }
      if (source.startsWith("node:") || nodeModules.has(name)) {
        // Tests and build configuration of the web app run on Node.
        if (rule.browserSafe && (isSource || from.startsWith("packages/"))) {
          context.report({ node, messageId: "node", data: { from, source } });
        }
        return;
      }
      if (isSource && "external" in rule && !rule.external.includes(name)) {
        context.report({
          node,
          messageId: "external",
          data: { from, allowed: rule.external.join(", ") },
        });
      }
    };

    /** @param {any} node */
    const checkSource = (node) => {
      if (node.source) check(node.source, node.source.value);
    };
    return {
      ImportDeclaration: checkSource,
      ExportNamedDeclaration: checkSource,
      ExportAllDeclaration: checkSource,
      ImportExpression: checkSource,
      /** @param {any} node `typeof import("…")` and `import("…").Type` */
      TSImportType: checkSource,
      /** @param {any} node */
      "CallExpression[callee.name='require']": (node) => {
        check(node, node.arguments[0]?.value);
      },
    };
  },
};
