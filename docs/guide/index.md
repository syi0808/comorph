# Introduction

Comorph treats structural search, semantic checks, and source edits as separate steps.

```txt
files.ts("src/**/*.ts")
  → find(pattern)
  → where(semantic guard)
  → edit(domain operation)
  → patch
```

A typical codemod reads like this:

```ts
import { call, capture, codemod, object } from "comorph";

export default codemod("move-server-port", ({ files }) => {
  files
    .ts("src/**/*.ts")
    .find(call`defineConfig(${capture.objectLike("config")})`)
    .where(
      ({ symbols }) =>
        symbols.reference("defineConfig")?.importedFrom("vite", "defineConfig") === true,
    )
    .edit(({ config }) => {
      object(config).move("server.port", "port").valueOrSkip();
    });
});
```

`find` selects a code shape. `where` excludes local functions and shadowed bindings with the same name. `edit` states the intent to move an object path. Comorph then applies only the required ranges to the original source.

## Packages

| Package               | Purpose                                                             |
| --------------------- | ------------------------------------------------------------------- |
| `comorph`             | Public codemod authoring API                                        |
| `@comorph/runner`     | Codebase execution, project validation, watch mode, and repro files |
| `@comorph/test-utils` | Vitest fixtures and codemod assertions                              |

Most codemods only need these three packages. The remaining `@comorph/*` packages expose lower layers for replacing the parser or extending Comorph itself.

## Edit transactions

Each `edit` callback is one transaction. If the callback calls `skip`, `review`, or `fail`, or if Comorph cannot create a safe patch, all edits recorded for that match are discarded. Other matches and files continue to run.

Comorph does not force a change when the input is ambiguous. It records a diagnostic instead, which lets a large migration separate automatic changes from manual review.

Continue with [Getting started](./getting-started.md) to write a codemod and connect fixture tests and a codebase dry-run.
