# Semantic matching

Matching syntax alone cannot establish that two references use the same API.

```ts
import { defineConfig } from "vite";

defineConfig({}); // Migration target

function local(defineConfig) {
  defineConfig({}); // Different binding
}
```

Use `find` for structure and `where` for binding conditions.

## Check an import source

```ts
files
  .ts()
  .find(call`${capture.callee("factory")}(${capture.args("args")})`)
  .where(({ factory }) => factory.importedFrom("vite", "defineConfig"))
  .edit(() => {
    // Only vite's defineConfig reaches this callback.
  });
```

`importedFrom` accounts for named import aliases and shadowing at the reference.

```ts
factory.importedFrom("pkg", "named");
factory.importedAsDefaultFrom("pkg");
factory.importedAsNamespaceFrom("pkg");
```

## Inspect a reference and binding

```ts
.where(({ factory }) => {
  const binding = factory.binding();

  return (
    binding?.isImport() === true &&
    binding.importBinding()?.kind === "named" &&
    !factory.isShadowed()
  );
})
```

`ReferenceCapture` provides:

- `name()` and `binding()`
- `declaration()` and `references()`
- `isLocalBinding()`, `isGlobal()`, and `isShadowed()`
- import-source predicates

`BindingReference` provides `kind()`, `declaration()`, `references()`, `importBinding()`, and `isShadowedAt(node)`.

## Find uncaptured references

Use `symbols` for names that were not captured by the pattern.

```ts
.where(({ symbols }) => {
  const reference = symbols.reference("defineConfig");
  return reference?.importedFrom("vite", "defineConfig") === true;
})
```

`symbols.reference(name)` returns the first reference or `undefined`. `symbols.references(name)` returns every reference.

Identifiers written literally in a pattern are not added to the callback context. Capture a reference or use `symbols` when you need semantic information.

## Edit a reference

Reference captures can update the local name and its import.

```ts
.edit(({ factory }) => {
  factory.rename("defineBuild");
  factory.replaceImport({
    to: "@acme/build-v2",
    imported: "defineBuild",
  });
})
```

Set `preserveLocalName: true` to retain the current local alias:

```ts
factory.replaceImport({
  to: "@acme/build-v2",
  imported: "defineBuild",
  preserveLocalName: true,
});
```

`rename` changes the declaration and all references in the resolved binding. `replaceName` changes only the captured reference. `replaceImport` changes the import declaration, not the reference nodes, so preserve or rename the local name explicitly.

## Query import bindings from a program edit

For migrations that start at the file or program level, use the import manager to find a named
binding and then decide whether references should change.

```ts
files
  .ts()
  .findNode({ kind: "Program" })
  .edit(() => {
    const binding = imports().findNamed("SpyInstance", "vitest", { typeOnly: true }).valueOrSkip();

    binding.renameImported("MockInstance").valueOrSkip();

    if (binding.local() === "SpyInstance") {
      for (const reference of binding.references()) {
        reference.replaceName("MockInstance");
      }
    }
  });
```

If the import is aliased, `renameImported` changes only the imported side:

```ts
import type { SpyInstance as VitestSpy } from "vitest";
```

becomes:

```ts
import type { MockInstance as VitestSpy } from "vitest";
```

For codebase migrations, avoid editing based on a name comparison alone. Verify at least the import source or binding kind, and emit a review diagnostic when the binding cannot be resolved.
