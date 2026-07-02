import { call, capture, codemod, createOxcParser, runTransform } from "comorph";
import { describe, expect, it } from "vitest";

const source = "target(1);\n";

describe("engine control flow and diagnostics", () => {
  it("collects setup and edit diagnostics", async () => {
    const transform = codemod("diagnostics", ({ files, report }) => {
      report.diagnostic({
        code: "path.missing",
        severity: "review",
        message: "setup",
        confidence: "needs-review"
      });
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(({ diagnostic }) => {
          diagnostic({ code: "path.dynamic", message: "edit" });
        });
    });
    const result = await run(transform);
    expect(result.diagnostics.map((item) => item.code)).toEqual([
      "path.missing",
      "path.dynamic"
    ]);
  });

  it.each([
    ["skip", "skipped"],
    ["review", "review"],
    ["fail", "failed"]
  ] as const)("rolls back an edit after %s", async (method, severity) => {
    const transform = codemod(method, ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit((context) => {
          context.value.replaceWith(2);
          context[method]({
            code: "path.unsupported",
            message: method
          });
        });
    });
    const result = await run(transform);
    expect(result.files[0]?.output).toBe(source);
    expect(result.diagnostics[0]?.severity).toBe(severity);
  });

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
    expect((await run(editFailure)).diagnostics[0]?.message).toBe(
      "edit exploded"
    );
    expect((await run(predicateFailure)).diagnostics[0]?.message).toBe(
      "predicate exploded"
    );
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
                  }
                }
              : 2
          );
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        { path: "broken.ts", source },
        { path: "valid.ts", source }
      ]
    });

    expect(result.files.map((file) => file.output)).toEqual([
      source,
      "target(2);\n"
    ]);
    expect(result.diagnostics[0]).toMatchObject({
      code: "engine.internal-error",
      file: "broken.ts",
      message: "planning exploded"
    });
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
      files: [{ path: "broken.ts", source: "const = ;" }]
    });
    expect(result.files[0]?.changed).toBe(false);
    expect(result.diagnostics[0]?.code).toBe("engine.parse-error");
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
      files: [{ path: "input.ts", source: "compare(value, value);\n" }]
    });
    expect(result.files[0]?.output).toBe("compare(2, value);\n");
  });

  it("rejects empty codemod names", () => {
    expect(() => codemod("  ", () => {})).toThrow(/must not be empty/);
  });

  it("infers JavaScript, JSX, TSX, and module TypeScript syntax", async () => {
    const matches: string[] = [];
    const transform = codemod("syntax", ({ files }) => {
      files
        .ts()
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
        { path: "d.mts", source }
      ]
    });
    expect(matches).toEqual(["a.js", "b.jsx", "c.tsx", "d.mts"]);
  });
});

function run(transform: ReturnType<typeof codemod>) {
  return runTransform({
    transform,
    parser: createOxcParser(),
    files: [{ path: "input.ts", source }]
  });
}
