# `codemod` and file selection

## `codemod`

```ts
function codemod(name: string, setup: (context: CodemodContext) => void): CodemodModule;
```

Defines a codemod module. The name cannot be empty.

```ts
const transform = codemod("config-v2", ({ files, report }) => {
  // Register queries.
});
```

## `CodemodModule`

```ts
interface CodemodModule {
  readonly name: string;
  setup(context: CodemodContext): void;
}
```

This is the transform type accepted by the runner and test utilities.

## `CodemodContext`

```ts
interface CodemodContext {
  files: FileSelector;
  report: {
    diagnostic(diagnostic: Diagnostic): void;
  };
}
```

`files` starts a query. `report.diagnostic` adds a setup-level diagnostic that is not tied to an edit transaction.

## `FileSelector`

```ts
interface FileSelector {
  js(glob?: GlobInput): SourceQueryRoot;
  jsx(glob?: GlobInput): SourceQueryRoot;
  ts(glob?: GlobInput): SourceQueryRoot;
  tsx(glob?: GlobInput): SourceQueryRoot;
  jsLike(glob?: GlobInput): SourceQueryRoot;
  language(id: string, glob?: GlobInput): SourceQueryRoot;
}

type GlobInput = string | readonly string[];
```

### `js`

Selects `.js`, `.mjs`, and `.cjs`.

### `jsx`

Selects `.jsx`.

### `ts`

Selects `.ts`, `.mts`, and `.cts`. It does not include `.tsx`.

### `tsx`

Selects `.tsx`.

### `jsLike`

Selects every JavaScript and TypeScript extension above.

### `language`

`"js"` and `"javascript"` select JavaScript and JSX files. `"ts"` and `"typescript"` select TypeScript and TSX files. Any other value is treated as a file extension.

```ts
files.language("vue"); // *.vue
```

## Selector globs

File selector globs support `*`, `**`, and `?` and match the complete relative path.

```ts
files.ts("src/**/*.ts");
files.ts(["src/**/*.ts", "packages/*/index.ts"]);
```

The runner's `files` and `ignore` options discover files. Selector globs narrow the files already passed into the transform.
