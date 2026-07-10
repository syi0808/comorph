# Query API

## `querySource`

```ts
function querySource(source: string, options: QuerySourceOptions): ReadonlyQueryRoot;

interface QuerySourceOptions {
  filePath: string;
  language?: "jsLike" | "js" | "jsx" | "ts" | "tsx" | "javascript" | "typescript";
}
```

`querySource` parses a single source string and runs read-only pattern queries. It does not create
an edit transaction and cannot change source.

```ts
const query = querySource(source, {
  filePath: "vitest.config.ts",
  language: "jsLike",
});

const hasPoolOptions = query.find(objectProperty`poolOptions: ${capture("value")}`).some();
```

```ts
interface ReadonlyQueryRoot {
  find<P extends Pattern>(pattern: P): ReadonlyMatchedQuery<PatternCaptures<P>>;
}

interface ReadonlyMatchedQuery<Captures extends CaptureMap> {
  where(predicate: (context: Captures) => boolean): ReadonlyMatchedQuery<Captures>;
  some(): boolean;
  count(): number;
  forEach(callback: (context: Captures) => void): void;
}
```

Use `forEach` with ordinary JavaScript arrays to collect scanner findings:

```ts
const findings: { message: string; range: Span | undefined }[] = [];

query
  .find(objectProperty`${capture.identifier("name")}: ${capture("value")}`)
  .where(({ name }) => name.name() === "poolOptions")
  .forEach(({ property }) => {
    findings.push({
      message: "poolOptions is deprecated",
      range: property.span(),
    });
  });
```

For path-sensitive scanners, use the implicit `property` capture's conservative static path:

```ts
query
  .find(objectProperty`${capture("key")}: ${capture("value")}`)
  .where(({ property }) => {
    const path = property.staticPath();
    return path.kind === "value" && path.value === "test.deps.external";
  })
  .forEach(({ property }) => {
    findings.push({ message: "deprecated option", range: property.span() });
  });
```

Computed keys and spreads produce `unknown`; duplicate static keys produce `ambiguous`.

## `SourceQueryRoot`

```ts
interface SourceQueryRoot {
  use(policy: unknown): SourceQueryRoot;
  find<P extends Pattern>(pattern: P): MatchedQuery<PatternCaptures<P>>;
  findNode(selector: NodeSelector): MatchedQuery<{ node: NodeCapture }>;
  findAll(selector: NodeSelector): NodeCollection;
}
```

### `use`

Attaches a domain policy to the registered query.

```ts
files.ts().use(policy.balanced).find(pattern);
```

The current engine stores this value with the query, but the built-in domain editors do not read it yet. Pass a policy directly to `object(input, policy)` when using the built-in object editor.

### `find`

Finds nodes matching a pattern. Capture names and types flow into `where` and `edit`.

### `findNode`

Finds nodes by AST kind and provides a `node` capture.

```ts
files.ts().findNode({ kind: "CallExpression" });
```

Kind names follow the parser adapter. The default Oxc parser uses ESTree-style names.

### `findAll`

Creates a `NodeCollection` for a selector.

## `MatchedQuery`

```ts
interface MatchedQuery<Captures extends CaptureMap> {
  where(
    predicate: (context: Captures & { symbols: SymbolContext }) => boolean | GuardResult,
  ): MatchedQuery<Captures>;

  edit(
    transform: (
      context: Captures &
        EditControlContext & {
          file: FileEditApi;
          target: NodeCapture;
        },
    ) => void,
  ): void;
}
```

You can chain several `where` calls. Every predicate must pass.

```ts
type GuardResult =
  | { kind: "pass" }
  | { kind: "skip"; reason?: DiagnosticInput }
  | { kind: "review"; reason: DiagnosticInput };
```

`false` and a reasonless `skip` reject a match without a diagnostic.

## `EditControlContext`

```ts
interface EditControlContext {
  skip(reason: DiagnosticInput | unknown): never;
  review(reason: DiagnosticInput | unknown): never;
  fail(reason: DiagnosticInput | Error | unknown): never;
  diagnostic(input: DiagnosticInput): void;
}
```

`skip`, `review`, and `fail` roll back the active edit transaction. `diagnostic` defaults to `review` severity and `needs-review` confidence.

## `FileEditApi`

Every `edit` callback receives a `file` helper for program-level edits.

```ts
interface FileEditApi {
  insertAfterImports(value: NodeInput): void;
  pickLocalName(preferred: string, options?: PickLocalNameOptions): string;
}

interface PickLocalNameOptions {
  fallbacks?: readonly string[];
}
```

`insertAfterImports` inserts a statement after the shebang, directives, and import block. Multiple
insertions at the same boundary are merged in registration order.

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

`pickLocalName` avoids imported names and top-level declarations. It tries the preferred name,
then fallbacks, then numeric suffixes.

## `NodeCollection`

```ts
interface NodeCollection<T extends NodeCapture = NodeCapture> {
  filter(predicate: (node: T) => boolean): NodeCollection<T>;
  map<U extends NodeCapture>(mapper: (node: T) => U): NodeCollection<U>;
  forEach(callback: (node: T) => void): void;
  first(): T | undefined;
  at(index: number): T | undefined;
  replaceWith(value: NodeInput | ((node: T) => NodeInput)): void;
  remove(): void;
}
```

Collection operations run against each match during transform execution.

```ts
files
  .ts()
  .findAll({ kind: "CallExpression" })
  .filter((node) => node.text().startsWith("legacy("))
  .replaceWith((node) => expr`modern(${node})`);
```
