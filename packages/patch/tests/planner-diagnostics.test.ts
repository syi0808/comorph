import { createSourceIndex, type AstAdapter } from "@comorph/ast";
import { planPatches } from "@comorph/patch";
import { describe, expect, it } from "vitest";

describe("patch planner diagnostics", () => {
  it("rejects a remove command without a resolved source trace", () => {
    const sourceFile = { path: "input.ts", source: "x", ast: {} };
    const plan = planPatches(
      {
        sourceFile,
        adapter: {} as AstAdapter<object>,
        sourceIndex: createSourceIndex(sourceFile.source)
      },
      [
        {
          kind: "object.remove-property",
          path: "missing",
          target: {}
        }
      ],
    );
    expect(plan.patches).toEqual([]);
    expect(plan.diagnostics[0]?.code).toBe("patch.missing-span");
  });
});
