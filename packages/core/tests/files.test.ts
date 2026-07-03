import { describe, expect, it } from "vitest";
import { createFileSelector, TransformRegistry } from "../src/index.js";

describe("FileSelector", () => {
  it.each([
    ["js", ["a.js", "a.mjs", "a.cjs"], ["a.jsx", "a.ts", "a.tsx"]],
    ["jsx", ["a.jsx"], ["a.js", "a.ts", "a.tsx"]],
    ["ts", ["a.ts", "a.mts", "a.cts"], ["a.js", "a.jsx", "a.tsx"]],
    ["tsx", ["a.tsx"], ["a.js", "a.jsx", "a.ts"]],
    [
      "jsLike",
      ["a.js", "a.mjs", "a.cjs", "a.jsx", "a.ts", "a.mts", "a.cts", "a.tsx"],
      ["a.py", "a.rs"],
    ],
  ] as const)("selects only %s files", (method, accepted, rejected) => {
    const acceptsPath = registerAndReadFilter((files) => files[method]());

    for (const path of accepted) expect(acceptsPath(path)).toBe(true);
    for (const path of rejected) expect(acceptsPath(path)).toBe(false);
  });

  it("combines extension selection with glob filters", () => {
    const acceptsPath = registerAndReadFilter((files) =>
      files.ts(["src/**/*.ts", "packages/*/index.ts"]),
    );

    expect(acceptsPath("src/nested/value.ts")).toBe(true);
    expect(acceptsPath("packages/core/index.ts")).toBe(true);
    expect(acceptsPath("test/value.ts")).toBe(false);
    expect(acceptsPath("src/nested/value.js")).toBe(false);
  });

  it("supports language selectors without weakening JS profile selectors", () => {
    const acceptsPython = registerAndReadFilter((files) => files.language("python"));
    const acceptsTypeScript = registerAndReadFilter((files) => files.language("typescript"));

    expect(acceptsPython("tool.python")).toBe(true);
    expect(acceptsPython("tool.ts")).toBe(false);
    expect(acceptsTypeScript("tool.ts")).toBe(true);
    expect(acceptsTypeScript("tool.tsx")).toBe(true);
    expect(acceptsTypeScript("tool.js")).toBe(false);
  });
});

function registerAndReadFilter(
  select: (
    files: ReturnType<typeof createFileSelector>,
  ) => ReturnType<ReturnType<typeof createFileSelector>["ts"]>,
): (path: string) => boolean {
  const registry = new TransformRegistry();
  select(createFileSelector(registry))
    .find({
      kind: "pattern",
      nodeInputBrand: "template",
      patternKind: "expr",
      source: "x",
      captures: {},
      captureNames: [],
      compiled: { strings: ["x"], parts: [] },
    })
    .edit(() => {});

  const registered = registry.transforms[0];
  if (registered === undefined) throw new Error("transform was not registered");
  return registered.acceptsPath;
}
