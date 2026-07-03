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
});
