import {
  arrayExpr,
  arrayValue,
  call,
  callValue,
  capture,
  decl,
  exportDecl,
  expr,
  importDecl,
  identifier,
  jsx,
  literal,
  property,
  spread,
  objectValue,
  objectExpr,
} from "@comorph/pattern";
import type {
  ArgumentListCapture,
  BodyCapture,
  DeclarationCapture,
  IdentifierCapture,
  ImportSpecifiersCapture,
  JsxPropsCapture,
  LiteralCapture,
  ObjectLikeCapture,
  ParamListCapture,
  PatternCaptures,
  ReferenceCapture,
  StatementCapture,
} from "@comorph/types";
import { describe, expect, expectTypeOf, it } from "vitest";

describe("pattern capture validation", () => {
  it("infers named capture types", () => {
    const pattern = call`defineConfig(${capture.objectLike("config")})`;
    type Captures = PatternCaptures<typeof pattern>;
    expectTypeOf<Captures["config"]>().toEqualTypeOf<ObjectLikeCapture>();
    expect(pattern.captureNames).toEqual(["config"]);
  });

  it("rejects duplicate names in one pattern", () => {
    expect(() => expr`${capture("x")} + ${capture("x")}`).toThrow(
      'Duplicate capture name "x" is not allowed.',
    );
  });

  it("rejects reuse of the same capture object", () => {
    const item = capture("item");
    expect(() => expr`${item} + ${item}`).toThrow(/Duplicate capture name/);
  });

  it("rejects duplicates across a nested capture pattern", () => {
    const inner = objectExpr`{ value: ${capture("config")} }`;
    expect(() => call`use(${capture.node("config", inner)})`).toThrow(/Duplicate capture name/);
  });

  it("flattens nested capture names", () => {
    const inner = objectExpr`{ value: ${capture("value")} }`;
    const pattern = call`use(${capture.node("argument", inner)})`;
    expect(pattern.captureNames).toEqual(["argument", "value"]);
  });

  it("creates explicit and optional expression captures", () => {
    expect(capture.expression("value").captureType).toBe("expression");
    expect(capture.optional("maybe").captureType).toBe("optional");
  });

  it("creates a typed reference capture with matcher options", () => {
    const reference = capture.reference("callee", {
      expectedName: "defineConfig",
      kind: ["identifier", "call-callee"],
    });
    const pattern = call`${reference}(${capture.objectLike("config")})`;
    type Captures = PatternCaptures<typeof pattern>;

    expectTypeOf<Captures["callee"]>().toEqualTypeOf<ReferenceCapture>();
    expect(reference.captureType).toBe("reference");
    expect(reference.referenceOptions).toEqual({
      expectedName: "defineConfig",
      kind: ["identifier", "call-callee"],
    });
  });

  it("applies duplicate-name validation to reference captures", () => {
    expect(() => call`${capture.reference("value")}(${capture.objectLike("value")})`).toThrow(
      /Duplicate capture name/,
    );
  });

  it("creates every v0 pattern tag", () => {
    expect(decl`function value() {}`.patternKind).toBe("decl");
    expect(arrayExpr`[1, 2]`.patternKind).toBe("arrayExpr");
    expect(jsx`<Button />`.patternKind).toBe("jsx");
    expect(jsx.element`<Button>`.patternKind).toBe("jsxElement");
    expect(importDecl`import value from "pkg"`.patternKind).toBe("importDecl");
    expect(exportDecl`export { value }`.patternKind).toBe("exportDecl");
  });

  it("provides reference capture sugar with structural position hints", () => {
    expect(capture.callee("callee").referenceOptions).toEqual({ kind: "call-callee" });
    expect(capture.jsxTag("tag").referenceOptions).toEqual({ kind: "identifier" });
    expect(capture.memberObject("object").referenceOptions).toEqual({ kind: "member-object" });
    expect(capture.memberProperty("property").referenceOptions).toEqual({
      kind: "member-property",
    });
    expect(capture.importSpecifier("imported").referenceOptions).toEqual({
      kind: "import-specifier",
    });
    expect(capture.exportSpecifier("exported").referenceOptions).toEqual({
      kind: "export-specifier",
    });
  });

  it("creates typed scalar and list captures", () => {
    const descriptors = {
      statement: capture.statement("statement"),
      declaration: capture.declaration("declaration"),
      identifier: capture.identifier("identifier"),
      literal: capture.literal("literal"),
      params: capture.params("params"),
      args: capture.args("args"),
      elements: capture.elements("elements"),
      body: capture.body("body"),
      props: capture.props("props"),
      imports: capture.imports("imports"),
    };

    expectTypeOf(descriptors.statement.valueType).toEqualTypeOf<StatementCapture | undefined>();
    expectTypeOf(descriptors.declaration.valueType).toEqualTypeOf<DeclarationCapture | undefined>();
    expectTypeOf(descriptors.identifier.valueType).toEqualTypeOf<IdentifierCapture | undefined>();
    expectTypeOf(descriptors.literal.valueType).toEqualTypeOf<LiteralCapture | undefined>();
    expectTypeOf(descriptors.params.valueType).toEqualTypeOf<ParamListCapture | undefined>();
    expectTypeOf(descriptors.args.valueType).toEqualTypeOf<ArgumentListCapture | undefined>();
    expectTypeOf(descriptors.body.valueType).toEqualTypeOf<BodyCapture | undefined>();
    expectTypeOf(descriptors.props.valueType).toEqualTypeOf<JsxPropsCapture | undefined>();
    expectTypeOf(descriptors.imports.valueType).toEqualTypeOf<
      ImportSpecifiersCapture | undefined
    >();
    expect(Object.values(descriptors).map((item) => item.captureType)).toEqual([
      "statement",
      "declaration",
      "identifier",
      "literal",
      "params",
      "args",
      "many",
      "body",
      "props",
      "imports",
    ]);
  });

  it("builds composable node inputs and escapes literal values", () => {
    const value = objectValue({
      enabled: true,
      "not-an-identifier": literal("text"),
      items: arrayValue([1, identifier("existing")]),
    });

    expect(value.source).toBe(
      '{ enabled: true, "not-an-identifier": "text", items: [1, existing] }',
    );
    expect(callValue("configure", [value]).source).toBe(
      'configure({ enabled: true, "not-an-identifier": "text", items: [1, existing] })',
    );
    expect(() => identifier("not-valid!")).toThrow(/Invalid JavaScript identifier/);
    expect(() => literal(Number.NaN)).toThrow(/must be finite/);

    expect(
      objectValue([
        property("browser", identifier("browser")),
        spread(identifier("providerOptions")),
      ]).source,
    ).toBe("{ browser: browser, ...providerOptions }");
  });
});
