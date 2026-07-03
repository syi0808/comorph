# Engine API

## `runTransform`

```ts
async function runTransform<RawNode>(
  options: RunTransformOptions<RawNode>,
): Promise<RunTransformResult>;
```

Transforms in-memory source files with an explicit parser.

```ts
interface RunTransformOptions<RawNode = unknown> {
  transform: CodemodModule;
  files: readonly {
    path: string;
    source: string;
  }[];
  parser: ParserAdapter<RawNode>;
}

interface RunTransformResult {
  files: readonly RunFileResult[];
  diagnostics: readonly Diagnostic[];
}

interface RunFileResult {
  path: string;
  source: string;
  output: string;
  changed: boolean;
  matches: number;
}
```

Files run sequentially. A parse failure preserves the original source for that file. Setup and unexpected edit errors become `engine.internal-error` diagnostics instead of rejecting the promise.

## `createOxcParser`

```ts
function createOxcParser(): ParserAdapter;
```

Creates the default JavaScript and TypeScript parser adapter.

## `ParserAdapter`

```ts
interface ParserAdapter<RawNode = unknown> {
  readonly name: string;
  readonly ast: AstAdapter<RawNode>;
  parse(input: ParseInput): ParseResult<RawNode>;
}

interface ParseInput {
  path: string;
  source: string;
  syntax: "js" | "jsx" | "ts" | "tsx";
}

interface ParseResult<RawNode> {
  file: SourceFile<RawNode>;
  diagnostics: Diagnostic[];
  moduleInfo?: {
    imports: unknown[];
    exports: unknown[];
  };
}
```

`runTransform` infers syntax from the file extension before calling `parse`.

## Adapter interfaces

`comorph` exports the interfaces used to implement another language adapter:

```ts
interface LanguageAdapter<RawNode = unknown> extends ParserAdapter<RawNode> {
  readonly id: string;
  readonly matcher?: MatcherAdapter<RawNode>;
  readonly builder?: BuilderAdapter<RawNode>;
  readonly scope?: ScopeAdapter<RawNode>;
  readonly patch?: PatchAdapter<RawNode>;
}
```

- `MatcherAdapter.matches(pattern, node)` supplies pattern matching.
- `BuilderAdapter.build(input)` converts a `NodeInput` to a raw node.
- `ScopeAdapter.binding(node, name)` resolves a binding.
- `PatchAdapter.print(node)` prints a raw node.

The parser's `ast` adapter remains responsible for structural access, spans, imports, JSX, functions, and other syntax capabilities used by the built-in matcher and domain editors.

## Diagnostics

```ts
interface Diagnostic {
  code: DiagnosticCode;
  severity: "changed" | "skipped" | "review" | "failed";
  message: string;
  confidence: "safe" | "likely-safe" | "needs-review" | "unsafe";
  file?: string;
  range?: PatchRange;
  hint?: string;
  related?: RelatedLocation[];
}
```

`DiagnosticInput` requires `code` and `message`; every other diagnostic field is optional. The engine fills context-specific severity, confidence, and file values when they are omitted.
