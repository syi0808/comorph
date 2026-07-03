import { codemod } from "@comorph/core";
import { call, capture } from "@comorph/pattern";
import { createOxcParser } from "@comorph/parser-oxc";
import { describe, expect, it } from "vitest";
import { runFixture, testCodemod } from "../src/index.js";

const replaceOne = codemod("replace one", ({ files }) => {
  files
    .ts()
    .find(call`target(${capture("value")})`)
    .edit(({ value }) => {
      if (value.text() === "1") value.replaceWith(2);
    });
});

testCodemod(replaceOne, {
  name: "transforms a fixture and verifies every MVP invariant",
  input: `
    target(1);
  `,
  output: `
    target(2);
  `,
  assert: {
    parseOutput: true,
    idempotent: true,
    noInternalError: true,
  },
});

testCodemod(replaceOne, {
  name: "normalizes CRLF and repeated outer blank lines",
  input: "\r\n\r\n  target(1);\r\n\r\n",
  output: "\n\n  target(2);\n\n",
});

const reviewTarget = codemod("review target", ({ files }) => {
  files
    .ts()
    .find(call`target(${capture("value")})`)
    .edit(({ review }) => {
      review({ code: "path.target-exists", message: "target already exists" });
    });
});

testCodemod(reviewTarget, {
  name: "locks an unchanged review diagnostic",
  input: "target(1);",
  unchanged: true,
  diagnostics: [
    {
      code: "path.target-exists",
      severity: "review",
    },
  ],
});

describe("runFixture", () => {
  it("supports the CodemodFixture parser and fileName fields", async () => {
    const parser = createOxcParser();
    const result = await runFixture(replaceOne, {
      name: "custom parser",
      fileName: "input.ts",
      parser,
      input: "target(1);",
      output: "target(2);",
    });

    expect(result.files[0]).toMatchInlineSnapshot(`
      {
        "changed": true,
        "matches": 1,
        "output": "target(2);",
        "path": "input.ts",
        "source": "target(1);",
      }
    `);
  });

  it("keeps the legacy path-based fixture compatible", async () => {
    const result = await runFixture(replaceOne, {
      name: "legacy",
      path: "legacy.ts",
      input: "target(1);",
      output: "target(2);",
    });
    expect(result.files[0]?.path).toBe("legacy.ts");
  });
});
