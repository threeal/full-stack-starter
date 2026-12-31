import { defineConfig } from "oxlint";

export default defineConfig({
  plugins: [
    "import",
    "jsdoc",
    "jsx-a11y",
    "oxc",
    "promise",
    "react",
    "typescript",
    "unicorn",
    "vitest",
  ],
  categories: {
    correctness: "error",
    suspicious: "error",
    perf: "error",
  },
  rules: {
    "react/react-in-jsx-scope": "off",
    "vitest/expect-expect": ["error", { assertFunctionNames: ["expect", "expectReconnectAfter"] }],
  },
  options: {
    denyWarnings: true,
    reportUnusedDisableDirectives: "error",
    typeAware: true,
    typeCheck: true,
  },
});
