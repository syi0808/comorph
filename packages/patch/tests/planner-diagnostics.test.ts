import { captureRuntime, createSourceIndex, type AstAdapter } from "@comorph/ast";
import { planPatches } from "@comorph/patch";
import { describe, expect, it } from "vitest";

describe("patch planner diagnostics", () => {
  it("deduplicates identical source edits from repeated matches", () => {
    const sourceFile = { path: "input.ts", source: "old", ast: {} };
    const command = {
      kind: "source.replace" as const,
      range: { start: 0, end: 3 },
      replacement: "new",
    };
    const plan = planPatches(
      {
        sourceFile,
        adapter: {} as AstAdapter<object>,
        sourceIndex: createSourceIndex(sourceFile.source),
      },
      [command, { ...command }],
    );

    expect(plan.patches).toEqual([{ range: command.range, replacement: command.replacement }]);
    expect(plan.diagnostics).toEqual([]);
  });

  it("rejects a remove command without a resolved source trace", () => {
    const sourceFile = { path: "input.ts", source: "x", ast: {} };
    const plan = planPatches(
      {
        sourceFile,
        adapter: {} as AstAdapter<object>,
        sourceIndex: createSourceIndex(sourceFile.source),
      },
      [
        {
          kind: "object.remove-property",
          path: "missing",
          target: {},
        },
      ],
    );
    expect(plan.patches).toEqual([]);
    expect(plan.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "patch.missing-span",
          "confidence": "needs-review",
          "file": "input.ts",
          "message": "A source span is missing for missing; no changes were applied.",
          "severity": "review",
        },
      ]
    `);
  });

  it("turns an invalid UTF-8 capture span into a diagnostic", () => {
    const sourceFile = { path: "input.ts", source: "é", ast: {} };
    const sourceIndex = createSourceIndex(sourceFile.source);
    const target = {
      [captureRuntime]: {
        adapter: {} as AstAdapter<object>,
        sourceIndex,
      },
      span: () => ({ start: 1, end: 2, unit: "utf8-byte" as const }),
    };

    expect(() =>
      planPatches(
        {
          sourceFile,
          adapter: {} as AstAdapter<object>,
          sourceIndex,
        },
        [{ kind: "node.replace", target, value: 1 }],
      ),
    ).not.toThrow();

    const plan = planPatches(
      {
        sourceFile,
        adapter: {} as AstAdapter<object>,
        sourceIndex,
      },
      [{ kind: "node.replace", target, value: 1 }],
    );
    expect(plan.patches).toEqual([]);
    expect(plan.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "patch.missing-span",
          "confidence": "needs-review",
          "file": "input.ts",
          "message": "A source span is missing for node replacement; no changes were applied.",
          "severity": "review",
        },
      ]
    `);
  });
});
