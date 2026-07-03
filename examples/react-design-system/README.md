# React design-system migration

This self-contained TSX migration example moves components from `@acme/ui-v1` to the v2 API. It
uses Comorph domain APIs to edit JSX properties, replace component imports, and change child
structure.

## Migration goal

The legacy component imports `Button` and `Stack` from the v1 package.

```tsx
import { Button, Stack } from "@acme/ui-v1";

export function Card() {
  return (
    <>
      <Stack direction="row" spacing={2} />
      <LegacyPanel>
        <Button color="primary" disabled />
      </LegacyPanel>
    </>
  );
}
```

Applying both codemods produces the following result:

```tsx
import { ActionButton as Button, Flex as Stack } from "@acme/ui-v2";

export function Card() {
  return (
    <>
      <Stack axis="row" gap={2} />
      <LegacyPanel>
        <LayoutItem>
          <Button tone="brand" />
        </LayoutItem>
      </LegacyPanel>
    </>
  );
}
```

The v2 components are imported under aliases to preserve existing JSX tag names. This strategy
reduces unnecessary tag-renaming diffs in large migrations.

## Codemods

### `button-props`

[`codemods/button-props.ts`](./codemods/button-props.ts) finds self-closing `Button` elements with a
structural pattern.

1. Captures the imported JSX tag reference and complete property list.
2. Removes `color` while preserving its value with `jsxProps().take("color")`.
3. Maps `primary → brand` and `secondary → accent` through `mapString()`.
4. Writes the mapped value to the new `tone` property.
5. Removes the boolean `disabled` property.
6. Removes the v1 `Button` import and preserves any existing local alias for `ActionButton`.

Both self-closing and child-bearing elements are supported. Inputs containing dynamic expressions,
spreads, or duplicate properties are handled through JSX domain diagnostics when their safety
cannot be established.

### `stack-layout`

[`codemods/stack-layout.ts`](./codemods/stack-layout.ts) registers two transformations:

- Matches imported `Stack` elements regardless of prop order or whether they contain children,
  preserves unrelated props and children, and moves `direction`/`spacing` to `axis`/`gap`.
- Captures all `LegacyPanel` children and wraps the first meaningful child in `LayoutItem`.

The second transformation uses `jsxChildren()` and skips panels that already contain a
`LayoutItem`. Applying the codemod repeatedly therefore leaves the output unchanged.

The application order is fixed by the `codemods` tuple in
[`codemods/index.ts`](./codemods/index.ts).

## Directory structure

```text
react-design-system/
├── codemods/
│   ├── button-props.ts
│   ├── stack-layout.ts
│   └── index.ts
├── dev/environment.ts
├── legacy-project/
│   ├── src/Card.tsx
│   ├── repro-cases/DynamicButton.tsx
│   └── check-migrated.mjs
├── tests/codemods.test.ts
├── package.json
└── vitest.config.ts
```

The fixtures enable the following assertions in addition to checking the expected JSX output:

- `parseOutput`: the transformed TSX must parse successfully.
- `idempotent`: a second run must produce the same output.
- `noInternalError`: the framework must not report internal errors.

## Running the example

Install dependencies from the repository root:

```bash
corepack pnpm install
```

Run only the React example fixtures:

```bash
corepack pnpm --filter @comorph-example/react-design-system test
```

Run all three examples and their combined API coverage:

```bash
corepack pnpm test:examples
```

Run only the automatic repro E2E for this example:

```bash
corepack pnpm exec vitest run \
  --project e2e \
  -t "react-design-system"
```

Run the complete repository verification:

```bash
corepack pnpm check
```

## Development environment API

[`dev/environment.ts`](./dev/environment.ts) provides project-level verification and watch
configurations.

- `verifyButtons()` uses `runProject()` to apply the Button codemod to a temporary project copy and
  verifies output parsing, idempotency, and the absence of internal errors.
- `verifyStackWatch()` uses `watchProject()` to rerun the Stack codemod and project command when
  source files change.

The default `runProject()` dry-run writes transformed output to a temporary project copy before
running commands. Type checks, tests, and builds can therefore inspect the migrated output without
modifying the legacy fixture.

Manage the returned watch handle through its lifecycle:

```ts
const handle = await verifyStackWatch();

console.log(handle.initial.summary);
console.log(handle.latest.summary);

await handle.close();
```

For a real application, add project-specific type-check and test commands to `commands`.

## Automatic repro verification

[`legacy-project/repro-cases/DynamicButton.tsx`](./legacy-project/repro-cases/DynamicButton.tsx)
uses a namespace import and a dynamic color expression:

```tsx
import * as UI from "@acme/ui-v1";

export const DynamicButton = () => <UI.Button color={resolveColor()} />;
```

The current `button-props` pattern intentionally leaves this input unchanged. The E2E test runs
`check-migrated.mjs` in a temporary project and treats the remaining `UI.Button` as a semantic
migration failure. The runner then creates a repro containing:

- The original file path and minimized input.
- The Button transform import.
- The `project-command-failed` reason.
- The failed command, exit code, and timeout status.

The test verifies that Vitest automatically discovers and executes the generated file before
cleaning up the temporary project.

## Suggested extensions

- Handle `UI.Button` through a semantic reference guard.
- Add an explicit mapping policy for dynamic `color` expressions.
- Rename opening and closing tags to `ActionButton` and `Flex`.
- Define `LayoutItem` selection rules for multiple children and JSX whitespace.
