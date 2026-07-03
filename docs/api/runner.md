# `@comorph/runner`

The runner discovers files, applies a codemod, verifies invariants, and can validate the migrated project. All run APIs are dry-run by default.

```ts
import {
  minimizeRepro,
  runCodebase,
  runProject,
  saveRepro,
  watchCodebase,
  watchProject,
} from "@comorph/runner";
```

## `runCodebase`

```ts
function runCodebase(options: RunCodebaseOptions): Promise<RunCodebaseResult>;
```

Discovers source files under `root`, applies one transform, runs optional assertions, and optionally writes successful output.

### Options

```ts
interface RunCodebaseOptions {
  transform: CodemodModule;
  root: string;
  files?: string | readonly string[];
  ignore?: string | readonly string[];
  parser?: ParserAdapter<any>;
  assert?: CodemodAssertions;
  repro?: ReproOptions;
  write?: boolean;
}
```

#### `transform`

- Type: `CodemodModule`
- Required

The codemod to run.

#### `root`

- Type: `string`
- Required

The project directory. Relative paths are resolved from the current process directory.

#### `files`

- Type: `string | readonly string[]`
- Default: `"**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"`

One or more file globs relative to `root`.

#### `ignore`

- Type: `string | readonly string[]`
- Default: `[]`

Additional exclusion globs. `**/node_modules/**` and `**/.git/**` are always excluded.

#### `parser`

- Type: `ParserAdapter`
- Default: `createOxcParser()`

Parser used for matching, editing, and output assertions.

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

- `parseOutput` parses transformed output and emits `assert.parse-output` on failure.
- `idempotent` runs the transform again and emits `assert.idempotent` if output changes.
- `noInternalError` turns an `engine.internal-error` into an `assert.internal-error`.

#### `repro`

- Type: `ReproOptions`
- Default: `undefined`

```ts
interface ReproOptions {
  save?: boolean;
  minimize?: boolean;
  dir?: string;
  transformImport?: string;
}
```

`save: true` writes assertion and internal-error repros. `dir` defaults to `comorph-repros` under the root. `transformImport` is written into the generated test and defaults to `"../transform"`.

#### `write`

- Type: `boolean`
- Default: `false`

Writes changed files to `root`. A file with a `failed` diagnostic is not written.

### Result

```ts
interface RunCodebaseResult {
  summary: RunSummary;
  files: RunFileResult[];
  diagnostics: Diagnostic[];
  repros: SavedRepro[];
}
```

```ts
interface RunSummary {
  scanned: number;
  matched: number;
  changed: number;
  unchanged: number;
  skipped: number;
  review: number;
  failed: number;
  repros: number;
}
```

`matched` counts all structural matches, including matches later rejected by `where`.

```ts
interface RunFileResult {
  path: string;
  source: string;
  output: string;
  changed: boolean;
  matches: number;
  diagnostics: Diagnostic[];
}
```

### Example

```ts
const result = await runCodebase({
  transform,
  root: process.cwd(),
  files: "src/**/*.ts",
  assert: {
    parseOutput: true,
    idempotent: true,
    noInternalError: true,
  },
});

if (result.summary.failed > 0) {
  process.exitCode = 1;
}
```

## `runProject`

```ts
function runProject(options: RunProjectOptions): Promise<RunProjectResult>;
```

Runs `runCodebase`, stages transformed output, and executes project commands in order.

### Options

`RunProjectOptions` includes every `RunCodebaseOptions` field.

```ts
interface RunProjectOptions extends RunCodebaseOptions {
  commands?: readonly ProjectCommand[];
  packageManager?: "pnpm" | "npm" | "yarn" | "bun" | "auto";
  env?: Record<string, string>;
  timeoutMs?: number;
}

type ProjectCommand =
  | string
  | {
      name?: string;
      command: string;
      cwd?: string;
      timeoutMs?: number;
    };
```

#### `commands`

- Type: `readonly ProjectCommand[]`
- Default: `[]`

Commands run sequentially. A string uses itself as the result name. An object can set a display name, a working directory relative to the staged root, and a per-command timeout.

#### `packageManager`

- Type: `"pnpm" | "npm" | "yarn" | "bun" | "auto"`
- Default: `undefined`

Reserved in the current API for package-manager-aware execution. Commands are not inferred from this field; provide `commands` explicitly.

#### `env`

- Type: `Record<string, string>`
- Default: `{}`

Values merged over `process.env` for project commands.

#### `timeoutMs`

- Type: `number`
- Default: `120000`

Default command timeout. A command-level value takes precedence.

### Dry-run staging

When `write` is not `true`, the runner copies the project to a temporary directory, excluding `.git` and `node_modules`. If the source project has a `node_modules` directory, the staged project uses a symlink to it. Transformed files are written only to this copy.

With `write: true`, commands run in the original root after successful files have been written.

### Result

```ts
interface RunProjectResult extends RunCodebaseResult {
  commands: ProjectCommandResult[];
}

interface ProjectCommandResult {
  name: string;
  command: string;
  cwd: string;
  exitCode: number | null;
  signal?: string;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  passed: boolean;
}
```

A failed command emits `project.command-failed`. Command failures add to `summary.failed`.

## `watchCodebase`

```ts
function watchCodebase(options: WatchCodebaseOptions): Promise<WatchHandle<RunCodebaseResult>>;
```

Runs `runCodebase` immediately, then reruns it after changes.

## `watchProject`

```ts
function watchProject(options: WatchProjectOptions): Promise<WatchHandle<RunProjectResult>>;
```

Runs `runProject` immediately, then reruns it after changes.

### Watch options

Both watch functions add these fields to their corresponding run options:

```ts
interface WatchOptions<Result> {
  watch?: string | readonly string[];
  debounceMs?: number;
  onResult?: (result: Result) => void | Promise<void>;
  onError?: (error: unknown) => void;
}
```

#### `watch`

- Type: `string | readonly string[]`
- Default: `[]`

Additional files to watch outside `root`. Each path is resolved from the current process directory.

#### `debounceMs`

- Type: `number`
- Default: `75`

Delay between a file event and the next run.

#### `onResult`

Called for the initial result and every successful rerun. Async callbacks are awaited.

#### `onError`

Called for watch errors and rejected reruns. If omitted, rerun errors are consumed by the watch loop.

### `WatchHandle`

```ts
interface WatchHandle<Result> {
  readonly initial: Result;
  readonly latest: Result;
  close(): Promise<void>;
}
```

`latest` initially equals `initial` and changes after successful reruns. `close` stops watchers, cancels a pending debounce timer, and waits for an active run.

## `minimizeRepro`

```ts
function minimizeRepro(options: MinimizeReproOptions): Promise<MinimizedRepro>;
```

Removes top-level statements while checking that the original failure still occurs.

```ts
interface MinimizeReproOptions {
  transform: CodemodModule;
  file: ReproFile;
  failure: ReproFailure;
  parser?: ParserAdapter<any>;
  preservesFailure?: (candidate: ReproFile) => boolean | Promise<boolean>;
}

interface MinimizedRepro {
  file: ReproFile;
  reason: ReproReason;
  minimized: boolean;
}
```

For `internal-error`, `parse-output-failed`, and `idempotent-failed`, the runner has built-in failure checks. A `project-command-failed` repro requires `preservesFailure`; `runProject` provides it automatically.

Imports are retained while individual non-import top-level statements are tested. If the source cannot be parsed, the failure does not reproduce, or no smaller input is found, the original file is returned with `minimized: false`.

## `saveRepro`

```ts
function saveRepro(options: SaveReproOptions): Promise<SavedRepro>;
```

Writes a deterministic `*.test.ts` file that imports `testCodemod`.

```ts
interface SaveReproOptions {
  transform: CodemodModule;
  failure: ReproFailure;
  dir: string;
  transformImport?: string;
  minimized?: boolean;
}

interface SavedRepro {
  path: string;
  reason: ReproReason;
  diagnostic?: Diagnostic;
  minimized: boolean;
}
```

The file name includes the reason and a stable hash of the transform, path, source, and command. If that path already exists, `saveRepro` returns it without overwriting the file.

## Repro types

```ts
type ReproReason =
  | "internal-error"
  | "parse-output-failed"
  | "idempotent-failed"
  | "project-command-failed"
  | "manual";

interface ReproFile {
  path: string;
  source: string;
  output?: string;
}

interface ReproFailure {
  reason: ReproReason;
  file: ReproFile;
  name?: string;
  diagnostic?: Diagnostic;
  command?: ProjectCommandResult;
}
```
