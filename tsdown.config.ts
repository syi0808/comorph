import { defineConfig } from "tsdown";

const packageNames = [
  "types",
  "ast",
  "edit",
  "pattern",
  "core",
  "domain-object",
  "patch",
  "engine",
  "parser-oxc",
  "test-utils",
  "comorph"
] as const;

export default defineConfig(
  packageNames.map((packageName) => ({
    name: packageName,
    entry: {
      index: `packages/${packageName}/src/index.ts`
    },
    outDir: `packages/${packageName}/dist`,
    format: "esm" as const,
    platform: "neutral" as const,
    target: "es2022" as const,
    dts: true,
    sourcemap: true,
    clean: true,
    deps: {
      neverBundle: [/^@comorph\//, "comorph", "oxc-parser"]
    }
  })),
);
