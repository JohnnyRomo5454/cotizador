import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import { workspaceBoundaries } from "./tools/eslint/workspace-boundaries.js";

const SKIPPED_TEST =
  "CallExpression[callee.object.name=/^(it|test|describe)$/][callee.property.name=/^(skip|only|todo|fixme|skipIf|runIf)$/]";

export default tseslint.config(
  { ignores: ["**/dist/", "coverage/", "test-results/", "playwright-report/", ".data/"] },
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ["eslint.config.js", "tools/eslint/*.js"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { local: { rules: { "workspace-boundaries": workspaceBoundaries } } },
    rules: {
      "local/workspace-boundaries": "error",
      "@typescript-eslint/ban-ts-comment": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      // Naming a property to leave it out of a copy is the clearest way to drop it.
      "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true }],
      eqeqeq: "error",
      "no-warning-comments": ["error", { terms: ["todo", "fixme", "hack"], location: "anywhere" }],
      "no-restricted-syntax": [
        "error",
        { selector: SKIPPED_TEST, message: "Skipped or focused tests are not allowed." },
      ],
    },
  },
  {
    // Library code receives its clock, ids and randomness, so tests stay deterministic.
    files: ["packages/*/src/**/*.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        { object: "Date", property: "now", message: "Receive the clock as a dependency." },
        { object: "Math", property: "random", message: "Receive randomness as a dependency." },
        { object: "crypto", property: "randomUUID", message: "Receive the id generator." },
      ],
      "no-restricted-globals": ["error", "process", "Buffer", "__dirname", "__filename"],
    },
  },
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "error" },
  },
  { files: ["**/*.js"], extends: [tseslint.configs.disableTypeChecked] },
);
