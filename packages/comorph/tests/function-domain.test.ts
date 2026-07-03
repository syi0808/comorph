import { codemod, createOxcParser, func, identifier, runTransform, stmt } from "comorph";
import { describe, expect, it } from "vitest";

describe("function domain", () => {
  it("renames functions and edits params/body", async () => {
    const flags: string[] = [];
    const transform = codemod("function-edit", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "FunctionDeclaration" })
        .edit(({ node }) => {
          const fn = func(node);
          flags.push(`${fn.isAsync()}:${fn.isGenerator()}`);
          fn.rename("newName");
          fn.params().append(identifier("options"));
          fn.body().prepend(stmt`console.log(options);`);
        });
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "async function* oldName(first) {}\n",
        },
      ],
    });

    expect(flags).toEqual(["true:true"]);
    expect(result.files[0]?.output).toBe(
      "async function* newName(first, options) {\n" + "  console.log(options);\n" + "}\n",
    );
  });

  it("reviews prepend on expression-bodied arrow functions", async () => {
    const source = "const fn = (value) => value;\n";
    const transform = codemod("arrow-body", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "ArrowFunctionExpression" })
        .edit(({ node }) =>
          func(node)
            .body()
            .prepend(stmt`before();`),
        );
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
          "code": "node.unsupported-function-body",
          "confidence": "needs-review",
          "file": "input.ts",
          "message": "Only block function bodies support prepend().",
          "severity": "review",
        },
      ]
    `);
  });

  it("reads and removes params and appends to an empty list", async () => {
    const transform = codemod("function-params", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "FunctionDeclaration" })
        .edit(({ node }) => {
          const params = func(node).params();
          if (params.get(0) === undefined) params.append(identifier("added"));
          else {
            expect(params.get(0)?.text()).toBe("first");
            params.remove(1);
            params.remove(99);
          }
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "function empty() {} function full(first, second) {}",
        },
      ],
    });
    expect(result.files[0]?.output).toBe("function empty(added) {} function full(first) {}");
  });
});
