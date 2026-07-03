# Testing codemods

Output equality is only one part of a codemod contract. Tests should also verify that the output parses, a second run makes no changes, and the engine reports no internal errors.

## `testCodemod`

```ts
import { testCodemod } from "@comorph/test-utils";
import transform from "./transform.js";

testCodemod(transform, {
  name: "moves the legacy option",
  fileName: "src/config.ts",
  input: `
    configure({
      legacy: true,
    });
  `,
  output: `
    configure({
      current: true,
    });
  `,
  assert: {
    parseOutput: true,
    idempotent: true,
    noInternalError: true,
  },
});
```

A fixture must specify exactly one of `output` or `unchanged: true`.

```ts
testCodemod(transform, {
  name: "leaves a local function unchanged",
  input: `
    const configure = (value) => value;
    configure({ legacy: true });
  `,
  unchanged: true,
});
```

## Assert diagnostics

Leaving unsafe input unchanged is part of the codemod contract.

```ts
testCodemod(transform, {
  name: "marks dynamic config for review",
  input: "configure(loadConfig());",
  unchanged: true,
  diagnostics: [
    {
      code: "path.unsupported",
      severity: "review",
    },
  ],
});
```

Expected diagnostics require `code` and `severity`. Add `message`, `file`, `confidence`, or `range` to assert those fields by partial equality. Expected entries must use the same order as the emitted diagnostics.

## `runFixture`

Use `runFixture` when you need the raw result without registering a Vitest test.

```ts
import { runFixture } from "@comorph/test-utils";
import { expect, test } from "vitest";

test("reports the match count", async () => {
  const result = await runFixture(transform, {
    name: "direct fixture",
    fileName: "input.ts",
    input: "configure({ legacy: true });",
    output: "",
  });

  expect(result.files[0]?.matches).toBe(1);
});
```

`runFixture` does not assert the fixture's `output`. It forwards the parser, file name, and input to `runTransform`, then returns the raw result.

## Recommended fixture set

A codemod usually needs these cases:

1. The smallest valid input
2. Valid input with aliases, different property order, or different formatting
3. A same-named local or shadowed binding
4. Already migrated input
5. Dynamic values, spreads, or comments that require review
6. Multiple matches in one file

Reuse common assertions:

```ts
const assertions = {
  parseOutput: true,
  idempotent: true,
  noInternalError: true,
} as const;
```

After fixture tests pass, use the [runner](./running-codemods.md) to dry-run a real codebase and validate project commands.
