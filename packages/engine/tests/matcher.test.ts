import { codemod } from "@comorph/core";
import { runTransform } from "@comorph/engine";
import { createOxcParser } from "@comorph/parser-oxc";
import { call, capture, objectExpr } from "@comorph/pattern";
import { describe, expect, it, vi } from "vitest";

describe("call matcher", () => {
  it("extracts captures and resolves imported symbols", async () => {
    const seen = vi.fn();
    const transform = codemod("matcher", ({ files }) => {
      files
        .ts()
        .find(call`defineConfig(${capture.objectLike("config")})`)
        .where(({ defineConfig }) => defineConfig.importedFrom("vite"))
        .edit(({ config }) => {
          seen(config.raw());
        });
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "vite.config.ts",
          source:
            'import { defineConfig } from "vite";\n' +
            "export default defineConfig({ enabled: true });\n"
        },
        {
          path: "other.ts",
          source: "defineConfig({ enabled: true });\n"
        }
      ]
    });

    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("distinguishes named import names from local aliases", async () => {
    const seen: string[] = [];
    const transform = codemod("named-imports", ({ files }) => {
      files
        .ts()
        .find(call`defineConfig(${capture.objectLike("config")})`)
        .where(({ defineConfig }) =>
          defineConfig.importedFrom("vite", "defineConfig"),
        )
        .edit(({ config }) => {
          seen.push(config.file.path);
        });
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "direct.ts",
          source:
            'import { defineConfig } from "vite";\n' +
            "defineConfig({});\n"
        },
        {
          path: "wrong-alias.ts",
          source:
            'import { foo as defineConfig } from "vite";\n' +
            "defineConfig({});\n"
        }
      ]
    });

    expect(seen).toEqual(["direct.ts"]);
  });

  it("resolves aliased, default, and namespace import kinds", async () => {
    const seen: string[] = [];
    const transform = codemod("import-kinds", ({ files }) => {
      files
        .ts()
        .find(call`dc(${capture.objectLike("config")})`)
        .where(({ dc }) => dc.importedFrom("vite", "defineConfig"))
        .edit(({ config }) => {
          seen.push(`named:${config.file.path}`);
        });
      files
        .ts()
        .find(call`defineConfig(${capture.objectLike("config")})`)
        .where(({ defineConfig }) =>
          defineConfig.importedAsDefaultFrom("vite"),
        )
        .edit(({ config }) => {
          seen.push(`default:${config.file.path}`);
        });
      files
        .ts()
        .find(call`vite.defineConfig(${capture.objectLike("config")})`)
        .where(({ vite }) => vite.importedAsNamespaceFrom("vite"))
        .edit(({ config }) => {
          seen.push(`namespace:${config.file.path}`);
        });
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "named.ts",
          source:
            'import { defineConfig as dc } from "vite";\n' +
            "dc({});\n"
        },
        {
          path: "default.ts",
          source: 'import defineConfig from "vite";\ndefineConfig({});\n'
        },
        {
          path: "namespace.ts",
          source:
            'import * as vite from "vite";\n' +
            "vite.defineConfig({});\n"
        }
      ]
    });

    expect(seen).toEqual([
      "named:named.ts",
      "default:default.ts",
      "namespace:namespace.ts"
    ]);
  });

  it("rejects imported references shadowed by inner declarations", async () => {
    const seen = vi.fn();
    const transform = codemod("shadowing", ({ files }) => {
      files
        .ts()
        .find(call`defineConfig(${capture.objectLike("config")})`)
        .where(({ defineConfig }) =>
          defineConfig.importedFrom("vite", "defineConfig"),
        )
        .edit(seen);
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: `
            import { defineConfig } from "vite";
            defineConfig({});
            {
              const defineConfig = local;
              {
                defineConfig({});
              }
            }
            {
              function defineConfig() {}
              defineConfig({});
            }
            {
              class defineConfig {}
              defineConfig({});
            }
            function nested(defineConfig) {
              defineConfig({});
            }
          `
        }
      ]
    });

    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("matches and flattens capture.node inner captures", async () => {
    const seen: string[] = [];
    const transform = codemod("nested", ({ files }) => {
      const shape = objectExpr`{ value: ${capture("value")} }`;
      files
        .ts()
        .find(call`use(${capture.node("argument", shape)})`)
        .edit(({ argument, value }) => {
          seen.push(
            argument.span() === undefined || value.span() === undefined
              ? "missing"
              : "matched",
          );
        });
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "use({ value: 42 });" }]
    });
    expect(seen).toEqual(["matched"]);
  });

  it("does not match a different call shape", async () => {
    const seen = vi.fn();
    const transform = codemod("shape", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(seen);
    });
    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "other(1); target(1, 2);" }]
    });
    expect(seen).not.toHaveBeenCalled();
  });
});
