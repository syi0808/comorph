import { fileURLToPath } from "node:url";
import { defineProject } from "vitest/config";

const packagePaths = {
  comorph: "comorph",
  "@comorph/ast": "ast",
  "@comorph/core": "core",
  "@comorph/domain-js": "domain-js",
  "@comorph/domain-object": "domain-object",
  "@comorph/edit": "edit",
  "@comorph/engine": "engine",
  "@comorph/parser-oxc": "parser-oxc",
  "@comorph/patch": "patch",
  "@comorph/pattern": "pattern",
  "@comorph/test-utils": "test-utils",
  "@comorph/types": "types",
} as const;

export const sourceAliases = Object.fromEntries(
  Object.entries(packagePaths).map(([packageName, directory]) => [
    packageName,
    fileURLToPath(new URL(`./packages/${directory}/src/index.ts`, import.meta.url)),
  ]),
);

export function createPackageTestConfig(configUrl: string, packageName: string) {
  return defineProject({
    root: fileURLToPath(new URL(".", configUrl)),
    resolve: {
      alias: sourceAliases,
    },
    test: {
      name: packageName,
      include: ["tests/**/*.test.ts"],
      environment: "node",
    },
  });
}
