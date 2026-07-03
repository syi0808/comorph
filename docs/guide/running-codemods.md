# Running codemods

Choose an API based on the execution scope.

| API                             | Purpose                                               |
| ------------------------------- | ----------------------------------------------------- |
| `runTransform`                  | Transform one or more in-memory sources               |
| `runCodebase`                   | Discover, transform, and optionally write files       |
| `runProject`                    | Transform files and run type checks, tests, or builds |
| `watchCodebase`, `watchProject` | Repeat execution after file changes                   |

## In-memory execution

```ts
import { createOxcParser, runTransform } from "comorph";
import transform from "./codemod.js";

const result = await runTransform({
  transform,
  parser: createOxcParser(),
  files: [
    {
      path: "src/config.ts",
      source: "configure({ legacy: true });",
    },
  ],
});
```

`result.files` contains input, output, change state, and match count. `result.diagnostics` contains all diagnostics.

## Codebase dry-run

```ts
import { runCodebase } from "@comorph/runner";

const result = await runCodebase({
  transform,
  root: process.cwd(),
  files: ["src/**/*.ts", "packages/**/*.tsx"],
  ignore: "**/*.generated.ts",
  assert: {
    parseOutput: true,
    idempotent: true,
    noInternalError: true,
  },
});
```

The default file set includes all JavaScript and TypeScript extensions. `node_modules` and `.git` are always excluded.

`write` defaults to `false`. Set it explicitly to update files:

```ts
await runCodebase({
  transform,
  root: process.cwd(),
  write: true,
});
```

Files with a `failed` diagnostic are not written.

## Project validation

```ts
const result = await runProject({
  transform,
  root: process.cwd(),
  files: "src/**/*.ts",
  commands: [
    { name: "typecheck", command: "pnpm typecheck" },
    { name: "unit tests", command: "pnpm test", timeoutMs: 180_000 },
  ],
  env: {
    NODE_ENV: "test",
  },
});
```

With `write: false`, the runner copies the project to a temporary directory and writes transformed output there before running commands. It excludes `.git` and `node_modules`; if the original `node_modules` exists, the temporary project uses it through a symlink.

Commands run in order. `result.commands` contains stdout, stderr, exit code, duration, and timeout state.

## Watch mode

```ts
const handle = await watchCodebase({
  transform,
  root: process.cwd(),
  files: "src/**/*.ts",
  watch: "./codemods/config.ts",
  debounceMs: 100,
  onResult(result) {
    console.table(result.summary);
  },
  onError(error) {
    console.error(error);
  },
});

try {
  console.log(handle.initial.summary);
  // handle.latest updates after a rerun.
} finally {
  await handle.close();
}
```

Changes under `root` are watched automatically. Add transform files outside the root with `watch`. Always call `close()` before ending the process.

## Save repro files

The runner can save assertion and project-command failures as Vitest fixtures.

```ts
await runProject({
  transform,
  root: process.cwd(),
  commands: ["pnpm typecheck"],
  repro: {
    save: true,
    minimize: true,
    dir: "comorph-repros",
    transformImport: "../codemods/config.js",
  },
});
```

`minimize: true` removes top-level statements while preserving the failure. Generated tests use `testCodemod` from `@comorph/test-utils`.
