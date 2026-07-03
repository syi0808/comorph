# Node service migration

This self-contained example migrates a TypeScript service that uses middleware and logging APIs. It
demonstrates function-domain editing, call argument changes, import/export migration, typed nodes,
and collection traversal in one project.

## Migration goal

The legacy service uses an Express-style `next` callback and the v1 logger.

```ts
import { legacyLog } from "@acme/logger-v1";

export function legacyMiddleware(request, response, next) {
  legacyLog("request", { path: request.path });
  next();
}

export { legacyLog } from "@acme/logger-v1";
```

Applying both codemods produces:

```ts
import { logEvent } from "@acme/logger-v2";

export function requestContextMiddleware(request, response, context) {
  context.startedAt = Date.now();

  logEvent("request", { path: request.path });
  context.next();
}

export { logEvent } from "@acme/logger-v2";
```

## Codemods

### `middleware-signature`

[`codemods/middleware-signature.ts`](./codemods/middleware-signature.ts) updates the function
declaration and callback invocation together.

1. Structurally matches `legacyMiddleware` declarations with `decl`, capturing parameters and body.
2. Resolves references bound to the captured third callback parameter.
3. Renames the function to `requestContextMiddleware` through `func()`.
4. Removes the third `next` parameter and appends `context`.
5. Prepends `context.startedAt = Date.now()` to the function body.
6. Replaces only callback-bound uses with `context.next`, without touching same-named outer values.

If the expected third parameter is absent, `review()` aborts the edit transaction. The first run
renames the function, so subsequent runs no longer select the same declaration.

### `logger-api`

[`codemods/logger-api.ts`](./codemods/logger-api.ts) migrates logger calls and module boundaries.

- Matches calls through semantic import references, including named import aliases.
- Replaces `legacyLog(message, details)` with `logEvent(message, details)`.
- Builds defaults for missing arguments with `literal()`.
- Preserves extra arguments and safely handles repeated calls in one file.
- Replaces the `@acme/logger-v1` named import with a v2 import.
- Replaces the v1 re-export using a v2 `exportDecl`.
- Uses typed `CallNode` and `ExportDeclarationNode` APIs for the nodes it actually edits.

In addition to the normal migration logic,
[`dev/public-api-reference.ts`](./dev/public-api-reference.ts) documents type-safe usage of less
common typed-node and collection APIs. Keeping these coverage-only operations outside the
production codemod prevents example scaffolding from obscuring the migration logic.

The application order of the two codemods is defined in
[`codemods/index.ts`](./codemods/index.ts).

## Directory structure

```text
node-service/
├── codemods/
│   ├── middleware-signature.ts
│   ├── logger-api.ts
│   └── index.ts
├── dev/
│   ├── environment.ts
│   └── public-api-reference.ts
├── legacy-project/
│   ├── src/service.ts
│   ├── repro-cases/dynamic-logger.ts
│   └── check-migrated.mjs
├── tests/codemods.test.ts
├── package.json
└── vitest.config.ts
```

## Running the example

Install dependencies from the repository root:

```bash
corepack pnpm install
```

Run only the Node service fixtures:

```bash
corepack pnpm --filter @comorph-example/node-service test
```

Run all three examples and the API coverage gate:

```bash
corepack pnpm test:examples
```

Run only the automatic repro E2E for this example:

```bash
corepack pnpm exec vitest run \
  --project e2e \
  -t "node-service"
```

Print only API symbol coverage:

```bash
corepack pnpm coverage:examples
```

Run the complete repository verification:

```bash
corepack pnpm check
```

The current combined result is `120/120 (100%)`. The gate fails below 98%.

## Development environment API

[`dev/environment.ts`](./dev/environment.ts) provides the following execution configurations:

- `dryRunMiddleware()` dry-runs the middleware migration with `runCodebase()` and verifies output
  parsing, idempotency, and internal errors.
- `verifyLogger()` applies the logger migration to a temporary copy through `runProject()` and runs
  a project command.
- `watchLogger()` watches both the source root and the transform file outside that root.

Because the transform is outside the project root, `watchLogger()` explicitly includes
`../codemods/logger-api.ts` in the `watch` option. Always close the returned handle:

```ts
const handle = await watchLogger();

try {
  console.log(handle.initial.summary);
  // Inspect handle.latest after a source or transform change.
} finally {
  await handle.close();
}
```

Add `write: true` to `runCodebase()` or `runProject()` to modify real files. Files containing failed
diagnostics are excluded from writes.

## Automatic repro verification

[`legacy-project/repro-cases/dynamic-logger.ts`](./legacy-project/repro-cases/dynamic-logger.ts)
uses a computed namespace call:

```ts
import * as logger from "@acme/logger-v1";

logger["legacyLog"]("dynamic");
```

`logger-api` handles only direct `legacyLog(...)` calls, so this input remains unchanged. The
automatic repro E2E verifies the following sequence:

1. Runs the codemod in a temporary project.
2. Lets `check-migrated.mjs` detect the remaining `legacyLog`.
3. Saves a `project-command-failed` repro through `runProject()`.
4. Minimizes the fixture to the required import and failing call.
5. Verifies that the generated test imports the correct transform and runs in Vitest.
6. Confirms that no files are written to the original `legacy-project`.

## API coverage

[`scripts/check-example-api-coverage.mjs`](../../scripts/check-example-api-coverage.mjs) counts
symbols resolved by the TypeScript checker rather than README strings or raw import counts.

The denominator includes:

- `comorph` runtime exports and authoring methods.
- `@comorph/runner` runtime exports and the watch lifecycle.
- `@comorph/test-utils` runtime exports.

Type-only exports, plain data fields in options and results, and direct low-level package APIs are
excluded. There is no per-example threshold; the combined coverage across all three examples must
remain at or above 98%.

## Suggested extensions

- Handle namespace and computed logger calls through semantic references.
- Support arrow functions and method declarations in the middleware migration.
- Connect real project type-check and test commands.
- Split skip, review, and fail policies according to project risk.
