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
    value:
      | TakenValue
      | ExpressionCapture
      | NodeCapture
      | NodeInput
      | string
      | number
      | boolean
      | null,
    options?: {
      overwrite?: boolean;
      insert?: "preserve-order" | "first" | "last";
      createParents?: boolean;
    },
  ): void;
  trySet(path, value, options?): PathSetResult;
  remove(path): PathRemoveResult;
  move(from, to): PathTakeResult;
  movePaths(paths: Readonly<Record<string, string | readonly string[]>>): void;
  rename(path, newKey): ObjectRenameResult;
  entries(path?): ObjectEntriesResult;
  takeEntries(path): ObjectEntriesResult;
  has(path): { kind: "yes" | "no" | "unknown" };
  raw(): unknown;
}
```

- `get` resolves a path without changing the source.
- `take` resolves and removes a property.
- `set` adds a property and raises a review signal on conflict or unsupported input. Missing
  intermediate objects are created by default; pass `createParents: false` to keep conservative
  behavior.
- `trySet` returns `ok`, `target-exists`, or `unsupported`.
- `remove` returns `ok`, `missing`, or `unsupported`.
- `move` takes a value and sets it at another path.
- `movePaths` moves every map entry and skips the current transaction if a source path is unavailable.
- `rename` changes only the final property key. It preserves position, comments, quote style,
  shorthand value semantics, and the original value source.
- `entries` returns static object entries as `{ key, value, property }`. Spreads and dynamic keys
  produce an explicit path failure.
- `takeEntries` reads static entries and removes the source object property when the read succeeds.

Object commands in one edit transaction share pending state. Reads observe preceding `set`, `take`,
and `remove` operations. The patch planner pairs moves and coalesces repeated insertions so composed
object migrations do not produce overlapping source patches.

String paths use `.` as the separator. Use an array for a property name that contains a period.

```ts
editor.get(["compilerOptions", "paths", "@scope/pkg"]);
```

Use `entries` and `takeEntries` when a migration needs to reassemble object properties:

```ts
const providerOptions = editor.takeEntries("test.browser.providerOptions").valueOrSkip();

editor.set(
  "test.browser.instances",
  arrayValue([
    objectValue([
      property("browser", browserName),
      ...providerOptions.map((entry) => property(entry.key, entry.value)),
    ]),
  ]),
);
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
  addNamed(
    imported: string,
    source: string,
    localOrOptions?:
      | string
      | {
          local?: string;
          typeOnly?: boolean;
        },
  ): void;
  removeNamed(imported: string, source: string, options?: { typeOnly?: boolean }): void;
  moveNamed(options: {
    imported: string;
    from: string;
    to: string;
    newImported?: string;
    typeOnly?: boolean;
  }): void;
  renameNamed(options: { imported: string; source: string; newImported: string }): void;
  changeSource(options: { from: string; to: string }): void;
  findNamed(
    imported: string,
    source: string,
    options?: { typeOnly?: boolean },
  ): ImportBindingResult;
  findDefault(source: string): ImportBindingResult;
  findNamespace(source: string): ImportBindingResult;
  removeDeclaration(source: string): void;
}
```

Operations are idempotent when the exact binding already exists. A conflicting default import or a comment-sensitive import raises a review diagnostic. Type-only imports are preserved and are not treated as value imports.

`renameNamed` changes the imported name while preserving its local binding. Reference renaming
remains a separate symbol operation.

### `ImportBindingHandle`

Use `findNamed`, `findDefault`, or `findNamespace` when a migration needs to query a binding before
editing its import or references. `removeDeclaration(source)` removes every declaration for the
source, including side-effect imports.

```ts
type ImportBindingResult = ValueResult<ImportBindingHandle, "value"> | PathFailure;

interface ImportBindingHandle {
  imported(): string | "default" | "*";
  local(): string;
  source(): string;
  kind(): "named" | "default" | "namespace";
  typeOnly(): boolean;
  remove(): ValueResult<void, "ok">;
  renameImported(name: string): ValueResult<void, "ok">;
  moveToSource(source: string): ValueResult<void, "ok">;
  references(): readonly ReferenceCapture[];
}
```

```ts
const binding = imports().findNamed("SpyInstance", "vitest", { typeOnly: true }).valueOrSkip();

binding.renameImported("MockInstance").valueOrSkip();

if (binding.local() === "SpyInstance") {
  for (const reference of binding.references()) {
    reference.replaceName("MockInstance");
  }
}
```

`renameImported` changes the imported name. If the import has no alias, the local import name is
updated too. If the import is aliased, the local name and references are preserved until you update
references explicitly.

`remove()` cleans up an import declaration when its last binding is removed. Binding edits and
source-level declaration removal stay unchanged and report `patch.comment-sensitive` when the
declaration or its trailing line comment carries comments. `renameImported()` applies only to named
bindings; default and namespace handles can be removed, moved, or inspected.

## Object property capture

`objectProperty` patterns add a `property: ObjectPropertyCapture` capture alongside explicit
interpolated captures.

```ts
files
  .jsLike()
  .find(objectProperty`reporters: ${capture("value")}`)
  .edit(({ property }) => {
    property.rename("plugins");
    property.setValue("modern");
  });
```

```ts
interface ObjectPropertyCapture {
  key(): string | undefined;
  value(): ExpressionCapture;
  rename(newKey: string): PropertyEditResult;
  setValue(value: NodeInput): PropertyEditResult;
  remove(): PropertyEditResult;
  parentObject(): ObjectLikeCapture;
  staticPath(): StaticPathResult;
}
```

Only static keys are edited safely. Computed keys raise a review diagnostic, and spread elements
are not object-property matches.

`staticPath()` returns `{ kind: "value", value }` for a static object chain. A computed key or a
spread anywhere in the chain returns `unknown`; a duplicate key returns `ambiguous`. Properties
outside an object chain also return `unknown`.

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
  readonly items: readonly NodeCapture[];
  get(index: number): NodeCapture | undefined;
  take(index: number): NodeCapture | undefined;
  set(index: number, value: NodeInput): void;
  append(value: NodeInput): void;
  remove(index: number): void;
  replaceAll(values: readonly NodeInput[]): void;
}
```

`replaceAll` defines the final element list for that editor. Earlier `set`, `append`, and `remove`
calls on the same editor are folded into one whole-list replacement, avoiding overlapping patches.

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
