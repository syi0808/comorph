import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const packagePaths = {
  comorph: "comorph",
  "@comorph/ast": "ast",
  "@comorph/core": "core",
  "@comorph/domain-object": "domain-object",
  "@comorph/edit": "edit",
  "@comorph/engine": "engine",
  "@comorph/parser-oxc": "parser-oxc",
  "@comorph/patch": "patch",
  "@comorph/pattern": "pattern",
  "@comorph/test-utils": "test-utils",
  "@comorph/types": "types"
} as const;

const resolve = {
  alias: Object.fromEntries(
    Object.entries(packagePaths).map(([packageName, directory]) => [
      packageName,
      fileURLToPath(
        new URL(`./packages/${directory}/src/index.ts`, import.meta.url),
      )
    ]),
  )
};

export default defineConfig({
  resolve,
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json-summary"],
      thresholds: {
        lines: 85,
        functions: 85,
        statements: 85,
        branches: 75
      },
      include: ["packages/*/src/**/*.ts"],
      exclude: ["packages/*/src/index.ts"]
    },
    projects: [
      {
        resolve,
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          environment: "node"
        }
      },
      {
        resolve,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node"
        }
      },
      {
        resolve,
        test: {
          name: "e2e",
          include: ["tests/e2e/**/*.test.ts"],
          environment: "node",
          testTimeout: 10_000
        }
      }
    ]
  }
});
