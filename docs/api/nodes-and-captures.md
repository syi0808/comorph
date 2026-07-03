# Nodes and captures

## `NodeCapture`

```ts
interface NodeCapture<RawNode = unknown> {
  readonly node: RawNode;
  readonly file: SourceFile<RawNode>;

  kind(): string;
  language(): string;
  raw(): RawNode;
  span(): Span | undefined;
  text(): string;

  parent(): NodeCapture<RawNode> | undefined;
  ancestors(): NodeCapture<RawNode>[];
  children(): NodeCapture<RawNode>[];

  is(kind: string): boolean;
  as<T extends NodeCapture<RawNode>>(kind: string): T | undefined;

  replaceWith(value: NodeInput): void;
  remove(): void;
  before(value: NodeInput): void;
  after(value: NodeInput): void;

  structurallyEquals(other: NodeCapture<RawNode>): boolean;
}
```

`raw()` returns a parser-specific node. Prefer the portable methods above unless an adapter-specific escape hatch is required.

## Specialized captures

| Type                 | Additional API                    |
| -------------------- | --------------------------------- | ---------- |
| `ExpressionCapture`  | `expression()`                    |
| `IdentifierCapture`  | `name()`, `rename()`, `binding()` |
| `LiteralCapture`     | `value()`                         |
| `NodeListCapture<T>` | `items`, `at(index)`              |
| `OptionalCapture<T>` | `value: T                         | undefined` |
| `ReferenceCapture`   | Binding and import operations     |

`StatementCapture`, `DeclarationCapture`, and `ObjectLikeCapture` are branded node types used to narrow valid operations.

## `ReferenceCapture`

```ts
interface ReferenceCapture<RawNode = unknown> extends NodeCapture<RawNode> {
  name(): string;
  rename(name: string): void;
  replaceName(name: string): void;
  replaceImport(input: ReplaceImportInput): void;

  binding(): BindingReference<RawNode> | undefined;
  importedFrom(source: string, imported?: string): boolean;
  importedAsDefaultFrom(source: string): boolean;
  importedAsNamespaceFrom(source: string): boolean;
  isLocalBinding(): boolean;
  isGlobal(): boolean;
  isShadowed(): boolean;
  declaration(): NodeCapture<RawNode> | undefined;
  references(): readonly ReferenceCapture<RawNode>[];
}
```

```ts
interface ReplaceImportInput {
  to: string;
  imported?: string;
  local?: string;
  preserveLocalName?: boolean;
}
```

`rename` updates the resolved declaration and every reference in the same binding. For an unresolved or global reference, it updates only the captured node. `replaceName` always updates only the captured reference.

`replaceImport` rewrites the import declaration but does not rename reference nodes. Use `preserveLocalName: true`, or pair it with `rename` or `replaceName` when the local name must change.

## `BindingReference`

```ts
interface BindingReference<RawNode = unknown> {
  name(): string;
  kind(): BindingKind;
  declaration(): NodeCapture<RawNode> | undefined;
  references(): readonly ReferenceCapture<RawNode>[];
  isImport(): boolean;
  importBinding(): ImportBinding | undefined;
  isShadowedAt(node: NodeCapture<RawNode>): boolean;
}
```

`BindingKind` is one of `import`, `const`, `let`, `var`, `function`, `class`, `parameter`, `global`, or `unknown`.

```ts
interface ImportBinding {
  source: string;
  kind: "default" | "named" | "namespace";
  imported: string | "default" | "*";
  local: string;
}
```

## `SymbolContext`

```ts
interface SymbolContext<RawNode = unknown> {
  reference(name: string): ReferenceCapture<RawNode> | undefined;
  references(name: string): readonly ReferenceCapture<RawNode>[];
}
```

`SymbolContext` is available as `symbols` inside `where`.

## Typed nodes

Use `node.as<T>(kind)` when a known AST kind should expose a typed read API.

### `CallNode`

```ts
interface CallNode extends ExpressionNode {
  callee(): ExpressionNode;
  args(): ArgumentListCapture;
  isCalled(name: string): boolean;
  importedFrom(source: string, imported?: string): boolean;
}
```

### `MemberNode`

```ts
interface MemberNode extends ExpressionNode {
  object(): ExpressionNode;
  property(): ExpressionNode;
  computed(): boolean;
  path(): string | undefined;
}
```

### `FunctionNode`

```ts
interface FunctionNode extends AstNode {
  name(): IdentifierNode | undefined;
  params(): ParamListCapture;
  body(): AstNode;
  isAsync(): boolean;
  isGenerator(): boolean;
}
```

### `VariableDeclarationNode`

```ts
interface VariableDeclarationNode extends AstNode {
  declarationKind(): "const" | "let" | "var";
  declarators(): AstNode[];
}
```

### `ImportDeclarationNode`

```ts
interface ImportDeclarationNode extends AstNode {
  source(): string;
  specifiers(): AstNode[];
  addNamed(imported: string, local?: string): void;
  addDefault(local: string): void;
  addNamespace(local: string): void;
  removeIfEmpty(): void;
}
```

### `ExportDeclarationNode`

```ts
interface ExportDeclarationNode extends AstNode {
  source(): string | undefined;
  specifiers(): AstNode[];
}
```

`IdentifierNode` and `LiteralNode` provide the same name, rename, binding, and value operations as their corresponding captures.
