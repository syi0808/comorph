# Patterns and builders

## Pattern tags

```ts
call`fn(${capture("arg")})`;
expr`left + ${capture("right")}`;
stmt`return ${capture("value")};`;
decl`const ${capture.identifier("name")} = ${capture("value")};`;
objectExpr`{ value: ${capture("value")} }`;
objectProperty`value: ${capture("value")}`;
arrayExpr`[${capture.elements("items")}]`;
jsx`<View ${capture.props("props")} />`;
jsx.element`<${capture.jsxTag("tag")} ${capture.props("props")}>`;
importDecl`import { ${capture.imports("imports")} } from "pkg"`;
exportDecl`export { ${capture.exports("exports")} }`;
```

Each tag returns a `Pattern` when its interpolations are capture descriptors, and a `TemplateNode` when they are `NodeInput` values.

`jsx.element` matches the opening shape of both self-closing and child-bearing elements.
`objectProperty` matches non-spread object properties and adds an automatic `property` capture.

## `capture`

| API                                 | Runtime value                                  |
| ----------------------------------- | ---------------------------------------------- |
| `capture(name)`                     | `ExpressionCapture`                            |
| `capture.expression(name)`          | `ExpressionCapture`                            |
| `capture.node(name, pattern?)`      | `NodeCapture`, optionally with nested captures |
| `capture.statement(name)`           | `StatementCapture`                             |
| `capture.declaration(name)`         | `DeclarationCapture`                           |
| `capture.identifier(name)`          | `IdentifierCapture`                            |
| `capture.literal(name)`             | `LiteralCapture`                               |
| `capture.objectLike(name)`          | `ObjectLikeCapture`                            |
| `capture.params(name)`              | `ParamListCapture`                             |
| `capture.args(name)`                | `ArgumentListCapture`                          |
| `capture.elements(name)`            | `NodeListCapture`                              |
| `capture.body(name)`                | `BodyCapture`                                  |
| `capture.props(name)`               | `JsxPropsCapture`                              |
| `capture.imports(name)`             | `ImportSpecifiersCapture`                      |
| `capture.exports(name)`             | `ExportSpecifiersCapture`                      |
| `capture.optional(name, inner?)`    | `OptionalCapture<T>`                           |
| `capture.many(name, inner?)`        | `NodeListCapture<T>`                           |
| `capture.reference(name, options?)` | `ReferenceCapture`                             |

Reference-position shorthands are `callee`, `jsxTag`, `memberObject`, `memberProperty`, `importSpecifier`, and `exportSpecifier`.

```ts
interface ReferenceCaptureOptions {
  expectedName?: string;
  kind?: ReferenceKind | readonly ReferenceKind[];
}

type ReferenceKind =
  | "identifier"
  | "member"
  | "call-callee"
  | "member-object"
  | "member-property"
  | "import-specifier"
  | "export-specifier";
```

## `identifier`

```ts
function identifier(name: string): TemplateNode;
```

Creates a JavaScript identifier. An invalid name throws a `TypeError`.

## `literal`

```ts
function literal(value: string | number | boolean | null): TemplateNode;
```

Strings become JSON string literals. Numbers must be finite.

## `objectValue`

```ts
function objectValue(
  properties: Readonly<Record<string, NodeInput>> | readonly ObjectValueEntry[],
): TemplateNode;
function property(key: string, value: NodeInput): ObjectPropertyBuilder;
function spread(value: NodeInput): ObjectSpreadBuilder;
```

Creates an object expression.

```ts
objectValue({
  name: "audit",
  options: optionsCapture,
});

objectValue([property("browser", browserCapture), spread(providerOptionsCapture)]);
```

The record form is concise for ordinary objects. The ordered form preserves explicit property and
spread order.

## `arrayValue`

```ts
function arrayValue(values: readonly NodeInput[]): TemplateNode;
```

## `callValue`

```ts
function callValue(callee: string | TemplateNode, args: readonly NodeInput[]): TemplateNode;
```

A string callee is validated as an identifier. Pass a template for a member call.

```ts
callValue(expr`runtime.define`, [config]);
```

## `NodeInput`

```ts
type NodeInput = NodeCapture | TemplateNode | DomainValue | string | number | boolean | null;
```

A string is a string literal, not raw source code. Use a pattern tag as a builder for source structure.
