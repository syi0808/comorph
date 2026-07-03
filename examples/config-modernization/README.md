# Config modernization

This is a self-contained Comorph E2E example that migrates build configuration from
`@acme/build-v1` to the v2 format. It demonstrates how to separate configuration shape changes
from function argument changes using two codemods.

## Migration goal

The legacy code uses a nested `server` configuration and a two-argument `legacyPlugin` API.

```ts
import { createLegacyConfig, legacyPlugin } from "@acme/build-v1";

export default createLegacyConfig({
  server: {
    host: "0.0.0.0",
    port: 3000,
  },
  plugins: [legacyPlugin("audit", { verbose: true })],
});
```

Applying both codemods in order produces the following shape:

```ts
import { defineBuild as createLegacyConfig, definePlugin } from "@acme/build-v2";

export default createLegacyConfig({
  plugins: [
    definePlugin({
      name: "audit",
      options: { verbose: true },
    }),
  ],
  host: "0.0.0.0",
  port: 3000,
});
```

This example preserves the local API name while changing the package and imported name through an
alias. To rename the local name as well, add `rename()` to a reference capture.

## Codemods

### `config-shape`

[`codemods/config-shape.ts`](./codemods/config-shape.ts) performs the following operations:

1. Matches calls with `call` and captures the callee plus object argument.
2. Verifies that the callee resolves to the v1 named import, including local aliases.
3. Reads `server.host` and `server.port` through `object()`.
4. Writes the values to top-level `host` and `port` properties and removes `server`.
5. Removes the v1 import and adds a v2 alias import through `imports()`.

The codemod uses `valueOrSkip()`, so inputs whose required paths are missing or cannot be read
safely produce diagnostics instead of breaking the entire file.

### `plugin-options`

[`codemods/plugin-options.ts`](./codemods/plugin-options.ts) performs the following operations:

1. Matches imported `legacyPlugin(...)` calls and captures their complete argument lists.
2. Reads the plugin name and options while preserving additional trailing arguments.
3. Builds `definePlugin({ name, options })` using `objectValue()` and `callValue()`.
4. Removes the v1 import and adds the v2 `definePlugin` import.
5. Reports calls with missing arguments as an `edit.plugin-args` review diagnostic.

Both codemods handle repeated calls in one file and ignore shadowed or unrelated functions with
the same local names. They are exported in application order through the `codemods` tuple in
[`codemods/index.ts`](./codemods/index.ts).

## Directory structure

```text
config-modernization/
├── codemods/
│   ├── config-shape.ts
│   ├── plugin-options.ts
│   └── index.ts
├── dev/
│   └── environment.ts
├── legacy-project/
│   ├── src/build.ts
│   ├── repro-cases/dynamic-config.ts
│   └── check-migrated.mjs
├── tests/codemods.test.ts
├── package.json
└── vitest.config.ts
```

- `legacy-project/src` contains inputs that should migrate successfully.
- `legacy-project/repro-cases` contains dynamic inputs that the current codemods do not handle.
- `tests` verifies output, parsing, idempotency, and the absence of internal errors.
- `dev/environment.ts` is the development entry point that composes runner and repro APIs.

## Running the example

Install dependencies from the repository root:

```bash
corepack pnpm install
```

Run only this example's fixtures:

```bash
corepack pnpm --filter @comorph-example/config-modernization test
```

Run all three examples and check their combined API coverage:

```bash
corepack pnpm test:examples
```

Run only the automatic repro E2E for this example:

```bash
corepack pnpm exec vitest run \
  --project e2e \
  -t "config-modernization"
```

Run type checking, test coverage, example API coverage, builds, and distribution smoke tests:

```bash
corepack pnpm check
```

## Development environment API

[`dev/environment.ts`](./dev/environment.ts) provides a programmatic codemod development API
rather than a CLI wrapper.

- `inspectConfigSource(source)` checks a single in-memory source with `runTransform()`.
- `dryRunConfig()` dry-runs `legacy-project/src` with `runCodebase()`.
- `verifyPluginProject()` applies the plugin codemod to a temporary project copy and runs a project
  command.
- `watchConfig()` reruns the config codemod when source files change.
- `storeManualRepro()` minimizes a failure and saves it as a `testCodemod()` fixture.

Import these functions from a small script or a Vitest test when integrating them into a project.
`runCodebase()` and `runProject()` do not modify source files by default. Specify `write: true` only
when the migration should be written to disk.

## Automatic repro verification

[`legacy-project/repro-cases/dynamic-config.ts`](./legacy-project/repro-cases/dynamic-config.ts)
passes the result of `loadConfig()` instead of an object literal:

```ts
createLegacyConfig(loadConfig());
```

The repository E2E test verifies this case as follows:

1. Copies the complete example into a temporary directory.
2. Dry-runs the codemod against the repro case.
3. Runs `check-migrated.mjs`, which fails after detecting the remaining legacy API.
4. Lets the runner generate a minimized `comorph-repros/*.test.ts` file.
5. Executes the generated repro in a separate Vitest process.
6. Deletes the temporary directory, leaving the worktree unchanged.

A project-command repro preserves command metadata, while the generated fixture locks the
codemod's file-level behavior at the time of the failure.

## Suggested extensions

- Rename the local API to `defineBuild` with `capture.reference()` and `rename()`.
- Apply `policy.aggressive` to configurations containing spreads.
- Separate review and skip policies for partially specified `server` objects.
- Add a migration script that writes both codemods sequentially.
