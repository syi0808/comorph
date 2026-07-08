# Editing code

Comorph has two levels of edit API:

- Node operations shared by all captures
- Domain editors for objects, imports, JSX, calls, arrays, and functions

## Node operations

```ts
node.replaceWith(expr`next()`);
node.remove();
node.before(stmt`before();`);
node.after(stmt`after();`);
```

Read a node with `text`, `kind`, `parent`, `children`, and `ancestors`. `raw()` is an escape hatch for code that must inspect the parser AST.

## Objects

```ts
const config = object(configCapture);

const port = config.take("server.port").valueOrSkip();
config.set("port", port);
config.remove("server");
```

`get` reads a property, while `take` reads and removes it. `move(from, to)` combines both operations.
`set` creates missing parent objects by default.

```ts
config.set("test.server.deps.external", external);
```

Pass `createParents: false` when a migration should review or skip missing parents instead.

```ts
config.movePaths({
  "server.host": "host",
  "server.port": "port",
});
```

For object restructuring, enumerate static entries and rebuild the destination:

```ts
const providerOptions = config.takeEntries("test.browser.providerOptions").valueOrSkip();

config.set(
  "test.browser.instances",
  arrayValue([
    objectValue([
      property("browser", browserName),
      ...providerOptions.map((entry) => property(entry.key, entry.value)),
    ]),
  ]),
);
```

If a path is missing or cannot be resolved safely because of a spread or dynamic key, `PathTakeResult` contains a failure state. Choose `valueOrSkip`, `valueOrReview`, or `valueOrFail` according to the migration policy.

## Imports

```ts
const manager = imports();

manager.removeNamed("legacyPlugin", "@acme/build-v1");
manager.addNamed("definePlugin", "@acme/build-v2");
manager.addDefault("runtime", "@acme/runtime");
```

`imports()` targets the file for the active edit transaction. Repeated calls in one transaction share the same manager state.

When references may need to change with an import, query the import binding first:

```ts
const binding = imports().findNamed("SpyInstance", "vitest", { typeOnly: true }).valueOrSkip();

binding.renameImported("MockInstance").valueOrSkip();

if (binding.local() === "SpyInstance") {
  for (const reference of binding.references()) {
    reference.replaceName("MockInstance");
  }
}
```

Aliases are preserved by default. For `import type { SpyInstance as VitestSpy }`, renaming the
imported name produces `MockInstance as VitestSpy` and leaves `VitestSpy` references alone.

## JSX props

```ts
const props = jsxProps(propsCapture);
const color = props.take("color").valueOrSkip();

props.set(
  "tone",
  color.mapString({
    primary: "brand",
    secondary: "accent",
  }),
);
props.remove("disabled");
```

Spread props, duplicate props, and dynamic values produce review results when Comorph cannot determine a safe edit. `mapString` only accepts string-valued JSX props.

## Call arguments

Edit `capture.args` directly or create a `callArgs` editor.

```ts
args.set(0, literal("next"));
args.setDefault(1, null);
args.append(expr`options`);
args.remove(2).valueOrSkip();
```

```ts
const args = callArgs(callNode);
const first = args.take(0);
args.append(first ?? literal(null));
```

The args capture is useful when rebuilding the complete list. `callArgs` accepts either a call node or an args capture and provides index-based operations.

## Arrays

```ts
const elements = arrayElements(arrayNode);

elements.set(0, literal("first"));
elements.append(expr`fallback`);
elements.remove(1);
```

Use `replaceAll` when the migration computes the final list. It records one whole-list replacement
for the editor, so earlier index edits on the same editor do not create overlapping patches.

```ts
elements.replaceAll([expr`finalA()`, expr`finalB()`]);
```

## Functions

```ts
const editor = func(functionNode);

editor.rename("requestContextMiddleware");
editor.params().remove(2);
editor.params().append(identifier("context"));
editor.body().prepend(stmt`context.startedAt = Date.now();`);
```

`body().prepend` requires a block body. Shapes without a safe edit range, such as an unparenthesized single arrow parameter, produce a review diagnostic.

## JSX children

```ts
const children = jsxChildren(element);
const first = children.get(0);

if (first !== undefined) {
  children.set(0, jsx`<LayoutItem>${first}</LayoutItem>`);
}
```

The editor provides `get`, `take`, `set`, `append`, and `remove`. A self-closing element cannot receive children.

## Transaction behavior

Edits across several domains in one match commit or roll back together.

```ts
.edit(({ plugin, args, review }) => {
  const first = args.at(0);
  if (first === undefined) {
    review({
      code: "edit.missing-plugin-name",
      message: "The plugin name argument is missing.",
    });
  }

  plugin.replaceName("definePlugin");
  imports().addNamed("definePlugin", "@acme/build-v2");
})
```

If `review` runs, edits recorded earlier in the callback are also discarded.
