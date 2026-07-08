# Writing codemods

## Define a codemod

`codemod(name, setup)` creates a `CodemodModule`. Use a stable name that describes the migration because runners and repro files use it to identify the transform.

```ts
import { codemod } from "comorph";

export default codemod("remove-deprecated-option", ({ files, report }) => {
  // Register queries here.
});
```

`setup` does not run once per file. It runs once at the start of a transform and registers queries.

## Select files

```ts
files.js();
files.jsx("src/**/*.jsx");
files.ts(["src/**/*.ts", "packages/*/index.ts"]);
files.tsx();
files.jsLike("src/**/*");
files.language("typescript");
```

Without a glob, a selector accepts every input file with the corresponding extension. Paths are relative to the runner root and use `/` separators.

## Find structure

Use `find` with a pattern:

```ts
files
  .ts()
  .find(call`configure(${capture.objectLike("config")})`)
  .edit(({ config }) => {
    // ...
  });
```

Use `findNode` when an AST kind is a better starting point:

```ts
files
  .ts()
  .findNode({ kind: "CallExpression" })
  .where(({ node }) => node.text().startsWith("configure("))
  .edit(({ node }) => {
    // ...
  });
```

`findAll` adds collection operations:

```ts
files
  .ts()
  .findAll({ kind: "ExpressionStatement" })
  .filter((node) => node.text().startsWith("debug("))
  .remove();
```

## Check meaning

Keep binding conditions such as import source, aliases, and shadowing in `where`.

```ts
.where(({ factory }) =>
  factory.importedFrom("@acme/build-v1", "createConfig"),
)
```

Return `false` to silently reject a match, or return a guard result to record why:

```ts
.where(({ config }) =>
  config.text().includes("loadConfig(")
    ? {
        kind: "review",
        reason: {
          code: "where.dynamic-config",
          message: "A dynamic configuration requires manual review.",
        },
      }
    : { kind: "pass" },
)
```

## Edit a match

The `edit` context contains pattern captures, the top-level `target`, a `file` helper, and control
functions.

```ts
.edit(({ config, target, file, skip, review, fail, diagnostic }) => {
  // Edit a capture or target.
})
```

- `skip(reason)` marks an expected non-application.
- `review(reason)` marks input that needs a decision.
- `fail(reason)` reports a failure that makes the result unsafe.
- `diagnostic(input)` adds information without stopping the transaction.
- `file.insertAfterImports(value)` inserts program-level setup after imports.
- `file.pickLocalName(preferred, options)` chooses a top-level name that avoids existing bindings.

`skip`, `review`, and `fail` do not return. They roll back all edits recorded for the current match.

```ts
.edit(({ file }) => {
  const utils = file.pickLocalName("utils", {
    fallbacks: ["browserUtils", "vitestBrowserUtils"],
  });

  file.insertAfterImports(
    stmt`const { page, userEvent: user } = ${identifier(utils)};`,
  );
})
```

## Scan without editing

Use `querySource` when migration logic needs to inspect one source string without registering a
codemod or creating edits.

```ts
const query = querySource(source, {
  filePath: "vitest.config.ts",
  language: "jsLike",
});

const hasPoolOptions = query.find(objectProperty`poolOptions: ${capture("value")}`).some();
```

The read-only query API intentionally stays small: `some`, `count`, and `forEach`.

## Make transforms idempotent

Running a codemod on its own output should produce no further changes. Exclude the new form in `where`, or inspect the current state before editing.

```ts
const editor = object(config);
if (editor.has("newOption").kind === "yes") return;

editor.move("oldOption", "newOption").valueOrSkip();
```

Use `assert.idempotent: true` in fixtures to enforce this contract on every change.
