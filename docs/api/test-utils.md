# `@comorph/test-utils`

`@comorph/test-utils` integrates Comorph fixtures with Vitest.

```ts
import { runFixture, testCodemod, type CodemodFixture } from "@comorph/test-utils";
```

Vitest 4 or later is a peer dependency.

## `testCodemod`

```ts
function testCodemod(transform: CodemodModule, fixture: CodemodFixture): void;
```

Registers one Vitest test using `fixture.name`.

```ts
testCodemod(transform, {
  name: "renames the imported API",
  fileName: "src/input.ts",
  input: `
    import { legacy } from "pkg-v1";
    legacy();
  `,
  output: `
    import { current } from "pkg-v2";
    current();
  `,
  assert: {
    parseOutput: true,
    idempotent: true,
    noInternalError: true,
  },
});
```

### Fixture

```ts
interface CodemodFixture {
  name: string;
  input: string;
  output?: string;
  unchanged?: boolean;
  parser?: ParserAdapter<any>;
  fileName?: string;
  diagnostics?: readonly ExpectedDiagnostic[];
  assert?: CodemodAssertions;
}
```

#### `name`

- Type: `string`
- Required

The Vitest test name.

#### `input`

- Type: `string`
- Required

Source passed to the transform. `testCodemod` normalizes CRLF to LF, removes outer blank lines, and removes common indentation.

#### `output`

- Type: `string`
- Required unless `unchanged: true`

Expected transformed source after the same block normalization as `input`.

#### `unchanged`

- Type: `boolean`
- Default: `false`

Set to `true` when expected output equals normalized input. A fixture must specify exactly one of `output` and `unchanged: true`.

#### `parser`

- Type: `ParserAdapter`
- Default: `createOxcParser()`

Used for the transform and parse-output assertion.

#### `fileName`

- Type: `string`
- Default: `"fixture.ts"`

Controls file selection and syntax inference. Use the same extension as the intended input.

#### `diagnostics`

- Type: `readonly ExpectedDiagnostic[]`
- Default: `[]`

```ts
type ExpectedDiagnostic = Pick<Diagnostic, "code" | "severity"> &
  Partial<Omit<Diagnostic, "code" | "severity">>;
```

The actual and expected arrays must have equal length. Each actual entry is compared with `expect.objectContaining`, in order.

#### `assert`

- Type: `CodemodAssertions`
- Default: `undefined`

```ts
interface CodemodAssertions {
  parseOutput?: boolean;
  idempotent?: boolean;
  noInternalError?: boolean;
}
```

`parseOutput` parses the transformed output. `idempotent` runs the transform on its output and requires no second change. `noInternalError` rejects `engine.internal-error` diagnostics, including those from the idempotency run.

## `runFixture`

```ts
function runFixture(
  transform: CodemodModule,
  fixture: CodemodFixture | TransformFixture,
): Promise<RunTransformResult>;
```

Runs one input and returns the raw engine result. It does not register a test or assert `output`, `unchanged`, diagnostics, or invariant options.

```ts
const result = await runFixture(transform, {
  name: "inspect output",
  fileName: "input.tsx",
  input: "export const View = () => <Legacy />;",
  output: "",
});

console.log(result.files[0]?.output);
```

The parser defaults to `createOxcParser()` and the file name defaults to `fixture.ts`.

## `TransformFixture`

```ts
/**
 * @deprecated Use CodemodFixture.
 */
interface TransformFixture {
  readonly name: string;
  readonly path?: string;
  readonly input: string;
  readonly output: string;
  readonly diagnosticCodes?: readonly string[];
}
```

`runFixture` continues to support this legacy type. `path` is treated as `fileName`. `testCodemod` only accepts `CodemodFixture`.
