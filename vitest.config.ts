import { defineConfig } from "vitest/config";
import { sourceAliases } from "./vitest.shared.js";

export default defineConfig({
  resolve: {
    alias: sourceAliases,
  },
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json-summary"],
      thresholds: {
        lines: 85,
        functions: 85,
        statements: 85,
        branches: 75,
      },
      include: ["packages/*/src/**/*.ts"],
      exclude: ["packages/*/src/index.ts"],
    },
    projects: [
      "packages/*/vitest.config.ts",
      "examples/*/vitest.config.ts",
      {
        resolve: {
          alias: sourceAliases,
        },
        test: {
          name: "e2e",
          include: ["tests/e2e/**/*.test.ts"],
          environment: "node",
          testTimeout: 10_000,
        },
      },
    ],
  },
});
