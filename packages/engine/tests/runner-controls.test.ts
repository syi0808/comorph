import {
  arrayValue,
  call,
  callValue,
  capture,
  codemod,
  createOxcParser,
  expr,
  objectValue,
  runTransform,
  stmt,
} from "comorph";
import type { NodeCollection } from "comorph";
import { describe, expect, it } from "vitest";

const source = "target(1);\n";

describe("engine control flow and diagnostics", () => {
  it("turns setup errors into a global failed diagnostic", async () => {
    const transform = codemod("setup-error", () => {
      throw new Error("setup exploded");
    });
    const result = await run(transform);
    expect(result.files[0]).toMatchInlineSnapshot(`
      {
        "changed": false,
        "matches": 0,
        "output": "target(1);
      ",
        "path": "input.ts",
        "source": "target(1);
      ",
      }
    `);
    expect(result.diagnostics[0]).toMatchInlineSnapshot(`
      {
        "code": "engine.internal-error",
        "confidence": "unsafe",
        "message": "setup exploded",
        "severity": "failed",
      }
    `);
  });

  it("collects setup and edit diagnostics", async () => {
    const transform = codemod("diagnostics", ({ files, report }) => {
      report.diagnostic({
        code: "path.missing",
        severity: "review",
        message: "setup",
        confidence: "needs-review",
      });
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(({ diagnostic }) => {
          diagnostic({ code: "path.dynamic", message: "edit" });
        });
    });
    const result = await run(transform);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "path.missing",
          "confidence": "needs-review",
          "message": "setup",
          "severity": "review",
        },
        {
          "code": "path.dynamic",
          "confidence": "needs-review",
          "file": "input.ts",
          "message": "edit",
          "severity": "review",
        },
      ]
    `);
  });

  it.each([
    ["skip", "skipped"],
    ["review", "review"],
    ["fail", "failed"],
  ] as const)("rolls back an edit after %s", async (method, _severity) => {
    const transform = codemod(method, ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit((context) => {
          context.value.replaceWith(2);
          context[method]({
            code: "path.unsupported",
            message: method,
          });
        });
    });
    const result = await run(transform);
    expect(result.files[0]?.output).toBe(source);
    expect(result.diagnostics).toMatchSnapshot();
  });

  it.each([
    ["skip", "skipped"],
    ["review", "review"],
    ["fail", "failed"],
  ] as const)(
    "does not allow a diagnostic input to override %s severity",
    async (method, _severity) => {
      const transform = codemod(`${method}-severity`, ({ files }) => {
        files
          .ts()
          .find(call`target(${capture("value")})`)
          .edit((context) => {
            context[method]({
              code: "path.unsupported",
              severity: method === "fail" ? "skipped" : "failed",
              message: method,
            });
          });
      });

      const result = await run(transform);
      expect(result.diagnostics).toMatchSnapshot();
    },
  );

  it("turns thrown edit and predicate errors into failed diagnostics", async () => {
    const editFailure = codemod("edit-error", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(() => {
          throw new Error("edit exploded");
        });
    });
    const predicateFailure = codemod("where-error", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .where(() => {
          throw new Error("predicate exploded");
        })
        .edit(() => {});
    });
    expect((await run(editFailure)).diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "engine.internal-error",
          "confidence": "unsafe",
          "file": "input.ts",
          "message": "edit exploded",
          "severity": "failed",
        },
      ]
    `);
    expect((await run(predicateFailure)).diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "engine.internal-error",
          "confidence": "unsafe",
          "file": "input.ts",
          "message": "predicate exploded",
          "severity": "failed",
        },
      ]
    `);
  });

  it("continues with later files after an unexpected planning error", async () => {
    const transform = codemod("planning-error", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(({ value }) => {
          value.replaceWith(
            value.file.path === "broken.ts"
              ? {
                  valueForAssignment() {
                    throw new Error("planning exploded");
                  },
                }
              : 2,
          );
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        { path: "broken.ts", source },
        { path: "valid.ts", source },
      ],
    });

    expect(result.files.map((file) => file.output)).toEqual([source, "target(2);\n"]);
    expect(result.diagnostics[0]).toMatchInlineSnapshot(`
      {
        "code": "engine.internal-error",
        "confidence": "unsafe",
        "file": "broken.ts",
        "message": "planning exploded",
        "severity": "failed",
      }
    `);
  });

  it("does not execute transforms on parse failures", async () => {
    const transform = codemod("parse", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(() => {
          throw new Error("must not execute");
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "broken.ts", source: "const = ;" }],
    });
    expect(result.files[0]?.changed).toBe(false);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "engine.parse-error",
          "confidence": "unsafe",
          "file": "broken.ts",
          "message": "Unexpected token",
          "severity": "failed",
        },
      ]
    `);
  });

  it("turns parser exceptions into internal diagnostics", async () => {
    const parser = {
      ...createOxcParser(),
      parse() {
        throw new Error("parser exploded");
      },
    };
    const result = await runTransform({
      transform: codemod("parser exception", () => {}),
      parser,
      files: [{ path: "input.ts", source }],
    });
    expect(result.files[0]).toMatchInlineSnapshot(`
      {
        "changed": false,
        "matches": 0,
        "output": "target(1);
      ",
        "path": "input.ts",
        "source": "target(1);
      ",
      }
    `);
    expect(result.diagnostics[0]).toMatchInlineSnapshot(`
      {
        "code": "engine.internal-error",
        "confidence": "unsafe",
        "file": "input.ts",
        "message": "parser exploded",
        "severity": "failed",
      }
    `);
  });

  it("replaces captures and compares their source structure", async () => {
    const transform = codemod("replace", ({ files }) => {
      files
        .ts()
        .find(call`compare(${capture("left")}, ${capture("right")})`)
        .edit(({ left, right }) => {
          if (left.structurallyEquals(right)) left.replaceWith(2);
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "compare(value, value);\n" }],
    });
    expect(result.files[0]?.output).toBe("compare(2, value);\n");
  });

  it("exposes the common typed node navigation and inspection methods", async () => {
    const seen: unknown[] = [];
    const transform = codemod("node-methods", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(({ value }) => {
          seen.push({
            kind: value.kind(),
            language: value.language(),
            text: value.text(),
            parent: value.parent()?.kind(),
            ancestors: value.ancestors().map((node) => node.kind()),
            children: value.children().length,
            isLiteral: value.is("Literal"),
            asLiteral: value.as("Literal") === value,
            asCall: value.as("CallExpression"),
            rawKind: (value.raw() as { type?: unknown }).type,
            span: value.span(),
          });
        });
    });

    await run(transform);

    expect(seen[0]).toMatchInlineSnapshot(`
      {
        "ancestors": [
          "CallExpression",
          "ExpressionStatement",
          "Program",
        ],
        "asCall": undefined,
        "asLiteral": true,
        "children": 0,
        "isLiteral": true,
        "kind": "Literal",
        "language": "typescript",
        "parent": "CallExpression",
        "rawKind": "Literal",
        "span": {
          "end": 8,
          "start": 7,
          "unit": "utf16-code-unit",
        },
        "text": "1",
      }
    `);
  });

  it("compares AST structure independently from formatting", async () => {
    const equal: boolean[] = [];
    const transform = codemod("structural-equality", ({ files }) => {
      files
        .ts()
        .find(call`compare(${capture("left")}, ${capture("right")})`)
        .edit(({ left, right }) => equal.push(left.structurallyEquals(right)));
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "compare({ value: 1 }, {value:1});\n",
        },
      ],
    });

    expect(equal).toEqual([true]);
  });

  it.each([
    ["remove", "target();\n"],
    ["before", "target(21);\n"],
    ["after", "target(13);\n"],
  ] as const)("records node.%s as a patch command", async (method, output) => {
    const transform = codemod(`node-${method}`, ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(({ value }) => {
          if (method === "remove") value.remove();
          if (method === "before") value.before(2);
          if (method === "after") value.after(3);
        });
    });

    expect((await run(transform)).files[0]?.output).toBe(output);
  });

  it("finds AST nodes by kind without a structural pattern", async () => {
    const seen: string[] = [];
    const transform = codemod("find-node", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "CallExpression" })
        .where(({ node }) => node.text().startsWith("target"))
        .edit(({ node }) => {
          seen.push(`${node.kind()}:${node.parent()?.kind()}`);
          node.remove();
        });
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "target(1);\nother(2);\n",
        },
      ],
    });

    expect(seen).toEqual(["CallExpression:ExpressionStatement"]);
    expect(result.files[0]?.output).toBe(";\nother(2);\n");
  });

  it("accepts typed pass, skip, and review where results", async () => {
    const edited: string[] = [];
    const transform = codemod("guard-result", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "CallExpression" })
        .where(({ node }) => {
          if (node.text().startsWith("pass")) return { kind: "pass" };
          if (node.text().startsWith("review")) {
            return {
              kind: "review",
              reason: {
                code: "where.rejected",
                message: "manual review required",
              },
            };
          }
          return { kind: "skip" };
        })
        .edit(({ node }) => edited.push(node.text()));
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "pass(); skip(); review();",
        },
      ],
    });

    expect(edited).toEqual(["pass()"]);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "where.rejected",
          "confidence": "needs-review",
          "file": "input.ts",
          "message": "manual review required",
          "severity": "review",
        },
      ]
    `);
  });

  it("serializes template and value builders as node inputs", async () => {
    const transform = codemod("builders", ({ files }) => {
      files
        .ts()
        .find(call`wrap(${capture("value")})`)
        .edit(({ value }) => {
          value.replaceWith(
            callValue("configure", [
              objectValue({
                original: value,
                items: arrayValue([1, "two"]),
              }),
            ]),
          );
        });
      files
        .ts()
        .find(call`template(${capture("value")})`)
        .edit(({ value }) => value.replaceWith(expr`nested(${value})`));
      files
        .ts()
        .findNode({ kind: "ExpressionStatement" })
        .where(({ node }) => node.text() === "target();")
        .edit(({ node }) => node.before(stmt`before();`));
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "wrap(source);\ntemplate(value);\ntarget();\n",
        },
      ],
    });

    expect(result.files[0]?.output).toBe(
      'wrap(configure({ original: source, items: [1, "two"] }));\n' +
        "template(nested(value));\n" +
        "before();\n" +
        "target();\n",
    );
  });

  it("runs findAll collections in deterministic traversal order", async () => {
    const seen: string[] = [];
    const transform = codemod("collections", ({ files }) => {
      files
        .ts()
        .findAll({ kind: "CallExpression" })
        .filter((node) => node.text().startsWith("target"))
        .map((node) => node.parent()!)
        .forEach((statement) => {
          seen.push(statement.text());
          statement.remove();
        });
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "target(1);\nother();\ntarget(2);\n",
        },
      ],
    });

    expect(seen).toEqual(["target(1);", "target(2);"]);
    expect(result.files[0]?.output).toBe("\nother();\n\n");
  });

  it("supports collection bulk replacement", async () => {
    const transform = codemod("collection-replace", ({ files }) => {
      files
        .ts()
        .findAll({ kind: "Literal" })
        .filter((node) => node.text() === "1")
        .replaceWith((node) => expr`wrap(${node})`);
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "const values = [1, 2, 1];" }],
    });

    expect(result.files[0]?.output).toBe("const values = [wrap(1), 2, wrap(1)];");
  });

  it("materializes collection first/at snapshots during execution", async () => {
    let collection: NodeCollection | undefined;
    const transform = codemod("collection-snapshot", ({ files }) => {
      collection = files
        .ts()
        .findAll({ kind: "CallExpression" })
        .filter((node) => node.text().startsWith("target"));
      expect(collection.first()).toBeUndefined();
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "target(1); other(); target(2);",
        },
      ],
    });

    expect(collection?.first()?.text()).toBe("target(1)");
    expect(collection?.at(1)?.text()).toBe("target(2)");
    expect(collection?.at(2)).toBeUndefined();
  });

  it("reports overlapping edits as a patch diagnostic", async () => {
    const transform = codemod("overlap", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(({ value }) => value.replaceWith(2));
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(({ value }) => value.replaceWith(3));
    });

    const result = await run(transform);
    expect(result.files[0]?.output).toBe(source);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "patch.overlap",
          "confidence": "needs-review",
          "file": "input.ts",
          "message": "Multiple edits target overlapping source ranges; no changes were applied.",
          "range": {
            "end": 8,
            "start": 7,
          },
          "related": [
            {
              "file": "input.ts",
              "message": "Overlapping edit starts here.",
              "range": {
                "end": 8,
                "start": 7,
              },
            },
          ],
          "severity": "review",
        },
      ]
    `);
  });

  it("rejects empty codemod names", () => {
    expect(() => codemod("  ", () => {})).toThrow(/must not be empty/);
  });

  it("infers JavaScript, JSX, TSX, and module TypeScript syntax", async () => {
    const matches: string[] = [];
    const transform = codemod("syntax", ({ files }) => {
      files
        .jsLike()
        .find(call`target(${capture("value")})`)
        .edit(({ value }) => {
          matches.push(value.file.path);
        });
    });
    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        { path: "a.js", source },
        { path: "b.jsx", source },
        { path: "c.tsx", source },
        { path: "d.mts", source },
      ],
    });
    expect(matches).toEqual(["a.js", "b.jsx", "c.tsx", "d.mts"]);
  });
});

function run(transform: ReturnType<typeof codemod>) {
  return runTransform({
    transform,
    parser: createOxcParser(),
    files: [{ path: "input.ts", source }],
  });
}
