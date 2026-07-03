import { call, callArgs, capture, codemod, createOxcParser, expr, runTransform } from "comorph";
import { describe, expect, it } from "vitest";

describe("call args domain", () => {
  it("gets, takes, sets, appends, and removes arguments", async () => {
    const seen: string[] = [];
    const transform = codemod("call-args", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "CallExpression" })
        .where(({ node }) => node.text().startsWith("target"))
        .edit(({ node }) => {
          const args = callArgs(node);
          seen.push(args.get(0)?.text() ?? "missing");
          args.take(1);
          args.set(0, expr`createValue()`);
          args.append(expr`options`);
          args.remove(20);
        });
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "target(first, second, third);\n",
        },
      ],
    });

    expect(seen).toEqual(["first"]);
    expect(result.files[0]?.output).toBe("target(createValue(), third, options);\n");
  });

  it("works directly with capture.args list captures", async () => {
    const transform = codemod("captured-args", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture.args("args")})`)
        .edit(({ args }) => callArgs(args).append(3));
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "target(1, 2);" }],
    });
    expect(result.files[0]?.output).toBe("target(1, 2, 3);");
  });

  it("reviews argument removal that could discard a comment", async () => {
    const source = "target(first /* keep */, second);";
    const transform = codemod("comment-args", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "CallExpression" })
        .edit(({ node }) => callArgs(node).remove(0));
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source }],
    });
    expect(result.files[0]?.output).toBe(source);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "patch.comment-sensitive",
          "confidence": "needs-review",
          "file": "input.ts",
          "message": "The edit touches a comment-sensitive range; no changes were applied.",
          "range": {
            "end": 25,
            "start": 7,
          },
          "severity": "review",
        },
      ]
    `);
  });

  it.each([
    ["empty", "target();", "target(value);"],
    ["trailing", "target(first,);", "target(first, value);"],
  ])("appends to %s argument lists", async (_name, source, output) => {
    const transform = codemod("append-args", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "CallExpression" })
        .edit(({ node }) => {
          const args = callArgs(node);
          expect(args.get(99)).toBeUndefined();
          expect(args.take(99)).toBeUndefined();
          args.append(expr`value`);
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source }],
    });
    expect(result.files[0]?.output).toBe(output);
  });

  it("removes the sole and last arguments", async () => {
    const transform = codemod("remove-args", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "CallExpression" })
        .edit(({ node }) => {
          const args = callArgs(node);
          args.remove(args.get(1) === undefined ? 0 : 1);
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "one(1); two(1, 2);" }],
    });
    expect(result.files[0]?.output).toBe("one(); two(1);");
  });
});
