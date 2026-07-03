# Query API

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
