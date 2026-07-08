import {
  arrayElements,
  arrayExpr,
  capture,
  codemod,
  createOxcParser,
  expr,
  runTransform,
} from "comorph";
import { describe, expect, it } from "vitest";

describe("array elements domain", () => {
  it("takes, sets, appends, and removes array elements", async () => {
    const transform = codemod("array-elements", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "ArrayExpression" })
        .edit(({ node }) => {
          const elements = arrayElements(node);
          elements.take(1);
          elements.set(0, expr`first()`);
          elements.append("last");
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "const values = [1, 2, 3];" }],
    });
    expect(result.files[0]?.output).toBe('const values = [first(), 3, "last"];');
  });

  it("handles empty, trailing-comma, and captured element lists", async () => {
    const transform = codemod("array-list-shapes", ({ files }) => {
      files
        .ts()
        .find(arrayExpr`[${capture.elements("elements")}]`)
        .edit(({ elements }) => {
          const editor = arrayElements(elements);
          editor.append(editor.get(0) === undefined ? 1 : 2);
          editor.remove(99);
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "const a = []; const b = [1,];" }],
    });
    expect(result.files[0]?.output).toBe("const a = [1]; const b = [1, 2];");
  });

  it("replaces all elements in one semantic edit", async () => {
    const transform = codemod("replace-array", ({ files }) => {
      files
        .ts()
        .find(arrayExpr`[${capture.elements("elements")}]`)
        .edit(({ elements }) => {
          const editor = arrayElements(elements);
          editor.replaceAll([...editor.items].reverse());
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "const values = [first(), second()];" }],
    });
    expect(result.files[0]?.output).toBe("const values = [second(), first()];");
  });

  it("replaces an element list with an empty list", async () => {
    const transform = codemod("clear-array", ({ files }) => {
      files
        .ts()
        .find(arrayExpr`[${capture.elements("elements")}]`)
        .edit(({ elements }) => arrayElements(elements).replaceAll([]));
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "const values = [first(), second()];" }],
    });
    expect(result.files[0]?.output).toBe("const values = [];");
  });

  it("lets replaceAll define the final array state after earlier index edits", async () => {
    const transform = codemod("replace-array-final-state", ({ files }) => {
      files
        .ts()
        .find(arrayExpr`[${capture.elements("elements")}]`)
        .edit(({ elements }) => {
          const editor = arrayElements(elements);
          editor.set(0, expr`ignored()`);
          editor.remove(1);
          editor.replaceAll([expr`finalA()`, expr`finalB()`]);
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "const values = [first(), second(), third()];" }],
    });

    expect(result.files[0]?.output).toBe("const values = [finalA(), finalB()];");
    expect(result.diagnostics).toEqual([]);
  });
});
