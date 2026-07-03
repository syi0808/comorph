# Domain editors

Domain editors describe an edit in terms of JavaScript or JSX concepts. They must be called inside an active `edit` callback.

## `object`

```ts
function object(
  input: ObjectLikeCapture | ExpressionCapture | NodeCapture,
  policy?: ObjectPolicyInput,
): ObjectEditor;
```

### `ObjectEditor`

```ts
interface ObjectEditor {
  get(path: string | readonly string[]): PathTakeResult;
  take(path: string | readonly string[]): PathTakeResult;
  set(
    path: string | readonly string[],
    value: TakenValue | ExpressionCapture | NodeCapture | string | number | boolean | null,
    options?: {
      overwrite?: boolean;
      insert?: "preserve-order" | "first" | "last";
    },
  ): void;
  trySet(path, value, options?): PathSetResult;
  remove(path): PathRemoveResult;
  move(from, to): PathTakeResult;
  movePaths(paths: Readonly<Record<string, string | readonly string[]>>): void;
  has(path): { kind: "yes" | "no" | "unknown" };
  raw(): unknown;
}
```

- `get` resolves a path without changing the source.
- `take` resolves and removes a property.
- `set` adds a property and raises a review signal on conflict or unsupported input.
- `trySet` returns `ok`, `target-exists`, or `unsupported`.
- `remove` returns `ok`, `missing`, or `unsupported`.
- `move` takes a value and sets it at another path.
- `movePaths` moves every map entry and skips the current transaction if a source path is unavailable.

String paths use `.` as the separator. Use an array for a property name that contains a period.

```ts
editor.get(["compilerOptions", "paths", "@scope/pkg"]);
```

### `PathTakeResult`

```ts
type PathTakeResult = TakenValue | PathFailure;

type PathFailureKind =
  | "missing"
  | "from-spread"
  | "overridden-by-spread"
  | "dynamic"
  | "ambiguous"
  | "multiple-consumers"
  | "unsupported";
```

A `TakenValue` provides `value()`, `valueForAssignment()`, `origin()`, `valueOrSkip()`, `valueOrReview()`, and `valueOrFail()`. A failure provides the same `valueOr*` methods together with `skip()`, `review()`, and `fail()`.

### `policy`

```ts
const policy: {
  conservative: ObjectPolicyInput;
  balanced: ObjectPolicyInput;
  aggressive: ObjectPolicyInput;
};
```

The presets configure const following, spread policy, consumer count, and maximum depth. Current defaults are:

| Preset         | `followConst` | `followSpreads` | `requireSingleConsumer` | `maxDepth` |
| -------------- | ------------: | --------------: | ----------------------: | ---------: |
| `conservative` |       `false` |         `false` |                  `true` |        `1` |
| `balanced`     |        `true` |         `false` |                  `true` |        `2` |
| `aggressive`   |        `true` |          `true` |                  `true` |        `3` |

The built-in object editor currently reads `followConst`, `requireSingleConsumer`, and `maxDepth`. `followSpreads`, `followImports`, `followFunctionReturns`, and the `on*` decision fields are reserved public options and do not yet change built-in editor behavior.

## `imports`

```ts
function imports(): ImportManager;

interface ImportManager {
  addDefault(local: string, source: string): void;
  addNamed(imported: string, source: string, local?: string): void;
  removeNamed(imported: string, source: string): void;
}
```

Operations are idempotent when the exact binding already exists. A conflicting default import or a comment-sensitive import raises a review diagnostic. Type-only imports are preserved and are not treated as value imports.

## `jsxProps`

```ts
function jsxProps(input: JsxPropsCapture): JsxPropsEditor;

interface JsxPropsEditor {
  get(name: string): JsxPropResult;
  take(name: string): JsxPropResult;
  set(name: string, value: NodeInput): void;
  remove(name: string): void;
  has(name: string): boolean;
}
```

`get` reads a static JSX value. `take` also removes the prop. A successful result contains a `JsxValue`:

```ts
interface JsxValue extends TemplateNode {
  mapString(mapping: Readonly<Record<string, string>>): TemplateNode;
}
```

Failure kinds are `missing`, `dynamic`, `ambiguous`, and `spread`. A result supports `valueOrSkip()` and, for failures, `valueOrReview()`.

## `jsxChildren`

```ts
function jsxChildren(input: NodeCapture): JsxChildrenEditor;

interface JsxChildrenEditor {
  get(index: number): NodeCapture | undefined;
  take(index: number): NodeCapture | undefined;
  set(index: number, value: NodeInput): void;
  append(value: NodeInput): void;
  remove(index: number): void;
}
```

The input must be a JSX element. `set` throws for a missing index, and `append` rejects self-closing elements.

## `callArgs`

```ts
function callArgs(input: NodeCapture | ArgumentListCapture): CallArgsEditor;

interface CallArgsEditor {
  get(index: number): NodeCapture | undefined;
  take(index: number): NodeCapture | undefined;
  set(index: number, value: NodeInput): void;
  append(value: NodeInput): void;
  remove(index: number): void;
}
```

The node input must be a call expression. Removing a missing index is a no-op; setting a missing index throws a `RangeError`.

`ArgumentListCapture` has a related whole-list API:

```ts
interface ArgumentListCapture extends NodeListCapture<ExpressionCapture> {
  set(index: number, value: NodeInput): void;
  replace(index: number, value: NodeInput): ListEditResult;
  setDefault(index: number, value: NodeInput): void;
  append(value: NodeInput): void;
  remove(index: number): ListEditResult;
  rest(start: number): readonly ExpressionCapture[];
}
```

## `arrayElements`

```ts
function arrayElements(input: NodeCapture | NodeListCapture): ArrayElementsEditor;

interface ArrayElementsEditor {
  get(index: number): NodeCapture | undefined;
  take(index: number): NodeCapture | undefined;
  set(index: number, value: NodeInput): void;
  append(value: NodeInput): void;
  remove(index: number): void;
}
```

## `func`

```ts
function func(input: NodeCapture): FunctionEditor;

interface FunctionEditor {
  params(): FunctionParamsEditor;
  body(): FunctionBodyEditor;
  rename(name: string): void;
  isAsync(): boolean;
  isGenerator(): boolean;
}

interface FunctionParamsEditor {
  get(index: number): NodeCapture | undefined;
  append(value: NodeInput): void;
  remove(index: number): void;
}

interface FunctionBodyEditor {
  prepend(value: NodeInput): void;
}
```

The input must be a function node. Anonymous functions cannot be renamed. `prepend` only supports block bodies.
