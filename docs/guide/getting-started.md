# Getting started

## Requirements

Comorph targets Node.js 22 and later. TypeScript is recommended, but the runtime API also works from JavaScript.

```bash
pnpm add comorph
pnpm add -D @comorph/runner @comorph/test-utils vitest
```

## Write a codemod

This codemod finds `legacyLog(...)` calls, then changes only calls imported from `@acme/logger-v1`.

```ts
// codemods/logger.ts
import { call, capture, codemod, literal } from "comorph";

export default codemod("logger-v2", ({ files }) => {
  files
    .jsLike("src/**/*")
    .find(call`${capture.callee("logger")}(${capture.args("args")})`)
    .where(({ logger }) => logger.importedFrom("@acme/logger-v1", "legacyLog"))
    .edit(({ logger, args }) => {
      logger.replaceName("logEvent");
      args.setDefault(0, literal("unknown"));
      args.setDefault(1, literal(null));
      logger.replaceImport({
        to: "@acme/logger-v2",
        imported: "logEvent",
      });
    });
});
```

`capture.callee("logger")` creates a reference capture with binding information. `capture.args("args")` captures the complete argument list as an editable list.

## Add a fixture test

```ts
// codemods/logger.test.ts
import { testCodemod } from "@comorph/test-utils";
import logger from "./logger.js";

testCodemod(logger, {
  name: "updates the logger import and default arguments",
  fileName: "src/logger.ts",
  input: `
    import { legacyLog } from "@acme/logger-v1";
    legacyLog();
  `,
  output: `
    import { logEvent } from "@acme/logger-v2";
    logEvent("unknown", null);
  `,
  assert: {
    parseOutput: true,
    idempotent: true,
    noInternalError: true,
  },
});
```

`testCodemod` registers a Vitest test. It normalizes indentation and outer blank lines so fixture bodies remain readable.

## Dry-run a codebase

```ts
// scripts/run-logger.ts
import { runCodebase } from "@comorph/runner";
import logger from "../codemods/logger.js";

const result = await runCodebase({
  transform: logger,
  root: process.cwd(),
  files: "src/**/*.{js,jsx,ts,tsx}",
  assert: {
    parseOutput: true,
    idempotent: true,
    noInternalError: true,
  },
});

console.table(result.summary);

for (const diagnostic of result.diagnostics) {
  console.error(diagnostic.severity, diagnostic.file, diagnostic.message);
}
```

`runCodebase` does not write files by default. Inspect `files[].output`, then set `write: true` only when you are ready to update the codebase.

## Validate a project

```ts
import { runProject } from "@comorph/runner";

const result = await runProject({
  transform: logger,
  root: process.cwd(),
  files: "src/**/*.ts",
  commands: ["pnpm typecheck", "pnpm test"],
});
```

During a dry-run, `runProject` writes transformed files to a temporary project copy before running the commands. Type checks and tests therefore see migrated output without modifying the original project.

Read [Writing codemods](./writing-codemods.md) and [Patterns and captures](./patterns-and-captures.md) next.
