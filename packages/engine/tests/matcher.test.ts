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
