# Patterns and captures

Patterns express JavaScript or TypeScript fragments as tagged template literals. Place captures in `${...}` positions to match structure and expose the nodes your codemod needs.

```ts
const pattern = call`${capture.callee("factory")}(
  ${capture.objectLike("options")}
)`;
```

When passed to `find`, this pattern adds typed `factory` and `options` values to the `where` and `edit` contexts.

## Pattern tags

| Tag           | Target                                                      |
| ------------- | ----------------------------------------------------------- |
| `call`        | Call expression                                             |
| `expr`        | Expression                                                  |
| `stmt`        | Statement                                                   |
| `decl`        | Declaration                                                 |
| `objectExpr`  | Object expression                                           |
| `arrayExpr`   | Array expression                                            |
| `jsx`         | JSX node                                                    |
| `jsx.element` | Opening shape of self-closing or child-bearing JSX elements |
| `importDecl`  | Import declaration                                          |
| `exportDecl`  | Export declaration                                          |

Pattern tags also work as builders. When interpolations are `NodeInput` values rather than capture descriptors, the tag returns a `TemplateNode`.

```ts
target.replaceWith(expr`createConfig(${config})`);
```

## Basic captures

```ts
capture("value");
capture.expression("value");
capture.node("node");
capture.statement("statement");
capture.declaration("declaration");
capture.identifier("name");
capture.literal("value");
capture.objectLike("config");
```

`capture("value")` is shorthand for `capture.expression("value")`. Prefer a specific capture when possible to receive a more precise type in callbacks.

## List captures

```ts
capture.params("params");
capture.args("args");
capture.elements("elements");
capture.body("body");
capture.props("props");
capture.imports("imports");
capture.exports("exports");
capture.many("items");
```

Every list capture has `items` and `at(index)`. `capture.args` also exposes argument editing methods.

```ts
call`run(${capture.args("args")})`;

args.setDefault(0, literal("default"));
args.append(expr`options`);
args.remove(2).valueOrSkip();
```

`capture.many(name, inner?)` matches zero or more nodes. It is useful for variable-length structures such as JSX children.

## Optional captures

```ts
call`target(${capture.optional("argument")})`;
```

An optional capture has the shape `{ value: T | undefined }`. Check `value` before using node methods.

```ts
.edit(({ argument }) => {
  argument.value?.replaceWith(literal("next"));
})
```

Pass an inner capture to narrow the value type:

```ts
capture.optional("value", capture.literal("literal"));
```

## Reference captures

Reference captures expose binding and import information.

```ts
capture.reference("factory", {
  expectedName: "defineConfig",
  kind: "call-callee",
});
```

Use a shorthand when the reference position is known:

```ts
capture.callee("callee");
capture.jsxTag("tag");
capture.memberObject("object");
capture.memberProperty("property");
capture.importSpecifier("imported");
capture.exportSpecifier("exported");
```

Use a reference capture instead of a general expression capture when a codemod must distinguish an import from a local value with the same name.

## Nested patterns

Pass a pattern as the second argument of `capture.node` to expose both the outer node and nested captures.

```ts
const options = objectExpr`{ mode: ${capture.literal("mode")} }`;
const pattern = call`configure(${capture.node("optionsNode", options)})`;

files
  .ts()
  .find(pattern)
  .edit(({ optionsNode, mode }) => {
    console.log(optionsNode.text(), mode.value());
  });
```

Capture names must be unique within a pattern, including nested patterns. Duplicate names throw when the pattern is created.

## Builders

Use builders instead of raw source strings when composing values:

```ts
identifier("options");
literal("production");
literal(42);
objectValue({ mode: "production", enabled: true });
arrayValue([1, 2, 3]);
callValue("defineConfig", [objectValue({ mode: "production" })]);
```

A string `NodeInput` becomes a JavaScript string literal. Use `identifier("name")` for an identifier and a tag such as `expr\`...\`` for code structure.
