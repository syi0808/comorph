import {
  arrayValue,
  call,
  callArgs,
  capture,
  codemod,
  expr,
  func,
  imports,
  jsxProps,
  object,
  objectExpr,
  objectProperty,
  objectValue,
  property,
  querySource,
  spread,
  stmt,
} from "comorph";

const dxPattern = call`${capture.callee("callee")}(${capture.args("args")})`;
declare const dxQuery: import("comorph").SourceQueryRoot;
dxQuery.find(dxPattern).edit(({ callee, args, target }) => {
  callee.replaceName("next");
  callee.replaceImport({ to: "next-package", imported: "next" });
  args.setDefault(0, null);
  args.rest(1);
  target.remove();
});
import type {
  BindingReference as PublicBindingReference,
  LanguageAdapter,
  NodeCapture as PublicNodeCapture,
  NodeInput,
  ReferenceCapture as PublicReferenceCapture,
  ReferenceCaptureOptions as PublicReferenceCaptureOptions,
} from "comorph";
import type {
  ExpressionCapture,
  NodeCapture,
  ObjectLikeCapture,
  OptionalCapture,
  PatternCaptures,
  ReferenceCapture,
  ObjectPropertyCapture,
} from "@comorph/types";

type Equal<Left, Right> =
  (<Value>() => Value extends Left ? 1 : 2) extends <Value>() => Value extends Right ? 1 : 2
    ? true
    : false;

declare function expectType<_Condition extends true>(): void;

const inner = objectExpr`{ value: ${capture("value")} }`;
const pattern = call`configure(
  ${capture.node("argument", inner)},
  ${capture.expression("expression")},
  ${capture.objectLike("config")},
  ${capture.optional("fallback")}
)`;
const referencePattern = call`${capture.reference("callee", { kind: "call-callee" })}(
    ${capture.objectLike("referenceConfig")}
  )`;
const propertyPattern = objectProperty`reporters: ${capture("propertyValue")}`;

type Captures = PatternCaptures<typeof pattern>;

expectType<Equal<keyof Captures, "argument" | "value" | "expression" | "config" | "fallback">>();
expectType<Equal<Captures["argument"], NodeCapture>>();
expectType<Equal<Captures["value"], ExpressionCapture>>();
expectType<Equal<Captures["expression"], ExpressionCapture>>();
expectType<Equal<Captures["config"], ObjectLikeCapture>>();
expectType<Equal<Captures["fallback"], OptionalCapture<ExpressionCapture>>>();

type ReferenceCaptures = PatternCaptures<typeof referencePattern>;
type PropertyCaptures = PatternCaptures<typeof propertyPattern>;
expectType<Equal<PropertyCaptures["property"], ObjectPropertyCapture>>();
expectType<Equal<PropertyCaptures["propertyValue"], ExpressionCapture>>();

expectType<Equal<keyof ReferenceCaptures, "callee" | "referenceConfig">>();
expectType<Equal<ReferenceCaptures["callee"], ReferenceCapture>>();
expectType<Equal<ReferenceCaptures["referenceConfig"], ObjectLikeCapture>>();
expectType<Equal<PublicReferenceCapture, ReferenceCapture>>();
expectType<Equal<PublicReferenceCapture["binding"], () => PublicBindingReference | undefined>>();
expectType<
  Equal<
    PublicReferenceCaptureOptions["kind"],
    import("@comorph/types").ReferenceCaptureOptions["kind"]
  >
>();

codemod("type-contract", ({ files }) => {
  files
    .ts()
    .find(pattern)
    .where((context) => {
      const { argument, value, expression, config, fallback } = context;
      // @ts-expect-error Literal identifiers are not implicit semantic keys.
      void context.configure;
      expectType<Equal<typeof argument, NodeCapture>>();
      expectType<Equal<typeof value, ExpressionCapture>>();
      expectType<Equal<typeof expression, ExpressionCapture>>();
      expectType<Equal<typeof config, ObjectLikeCapture>>();
      expectType<Equal<typeof fallback, OptionalCapture<ExpressionCapture>>>();
      return true;
    })
    .edit(({ argument, value, expression, config, fallback, diagnostic }) => {
      expectType<Equal<typeof argument, NodeCapture>>();
      expectType<Equal<typeof value, ExpressionCapture>>();
      expectType<Equal<typeof expression, ExpressionCapture>>();
      expectType<Equal<typeof config, ObjectLikeCapture>>();
      expectType<Equal<typeof fallback, OptionalCapture<ExpressionCapture>>>();

      object(argument);
      object(value);
      object(expression);
      const configObject = object(config);
      configObject.set("test.server.deps.external", arrayValue([expr`"react"`]));
      configObject.set("test.server.deps.external", true, { createParents: false });
      const takenEntries = configObject.takeEntries("test.browser.providerOptions").valueOrSkip();
      expectType<Equal<typeof takenEntries, readonly import("comorph").ObjectEntry[]>>();
      diagnostic({
        code: "path.missing",
        severity: "skipped",
        message: "missing",
        confidence: "safe",
      });

      // @ts-expect-error Optional captures must be unwrapped before use.
      object(fallback);
    });

  files
    .ts()
    .find(pattern)
    .edit((context) => {
      // @ts-expect-error Only captures declared by the pattern are available.
      void context.missing;
      // @ts-expect-error Semantic bindings from where() are not edit captures.
      void context.configure;
    });

  files
    .ts()
    .find(referencePattern)
    .where(({ callee, referenceConfig, symbols }) => {
      const symbol = symbols.reference("defineConfig");
      const symbolReferences = symbols.references("defineConfig");
      expectType<Equal<typeof callee, ReferenceCapture>>();
      expectType<Equal<typeof referenceConfig, ObjectLikeCapture>>();
      expectType<Equal<typeof symbol, ReferenceCapture | undefined>>();
      expectType<Equal<typeof symbolReferences, readonly ReferenceCapture[]>>();

      callee.name();
      callee.importedFrom("vite", "defineConfig");
      callee.importedAsDefaultFrom("vite");
      callee.importedAsNamespaceFrom("vite");
      callee.isLocalBinding();
      callee.isGlobal();
      callee.isShadowed();
      callee.binding();
      callee.declaration();
      callee.references();
      return true;
    })
    .edit(({ callee, referenceConfig }) => {
      expectType<Equal<typeof callee, ReferenceCapture>>();
      expectType<Equal<typeof referenceConfig, ObjectLikeCapture>>();
    });

  files
    .ts()
    .find(call`defineConfig(${capture.objectLike("config")})`)
    .where((context) => {
      // @ts-expect-error Literal identifiers are not implicitly added to the context.
      void context.defineConfig;
      return context.symbols.reference("defineConfig") !== undefined;
    })
    .edit(() => {});

  files
    .jsLike(["src/**/*.{js,ts}", "packages/*/index.ts"])
    .findNode({ kind: "CallExpression" })
    .where(({ node }) =>
      node.text() === "skip()"
        ? {
            kind: "skip",
            reason: { code: "where.rejected", message: "skip" },
          }
        : { kind: "pass" },
    )
    .edit(({ node }) => {
      expectType<Equal<typeof node, PublicNodeCapture>>();
      node.kind();
      node.language();
      node.parent();
      node.ancestors();
      node.children();
      node.before(expr`before()`);
      node.after(expr`after()`);
      node.remove();
    });

  files
    .tsx()
    .findAll({ kind: "CallExpression" })
    .filter((node) => node.text().startsWith("target"))
    .map((node) => node.parent()!)
    .replaceWith((node) => expr`wrap(${node})`);

  files
    .language("typescript")
    .findNode({ kind: "Program" })
    .edit(({ file }) => {
      const picked = file.pickLocalName("utils", { fallbacks: ["browserUtils"] });
      expectType<Equal<typeof picked, string>>();
      file.insertAfterImports(stmt`const value = ${picked};`);

      const manager = imports();
      manager.addNamed("useState", "react");
      imports().addNamed("Props", "react", { typeOnly: true });
      imports().moveNamed({
        imported: "WorkspaceSpec",
        from: "vitest",
        to: "vitest/node",
        newImported: "TestSpecification",
        typeOnly: true,
      });
      imports().renameNamed({
        imported: "WorkspaceSpec",
        source: "vitest",
        newImported: "TestSpecification",
      });
      imports().changeSource({ from: "old", to: "new" });
      const binding = manager.findNamed("SpyInstance", "vitest", { typeOnly: true }).valueOrSkip();
      expectType<Equal<typeof binding, import("comorph").ImportBindingHandle>>();
      binding.renameImported("MockInstance").valueOrSkip();
      binding.moveToSource("vitest/node").valueOrSkip();
      for (const reference of binding.references()) reference.replaceName("MockInstance");
      const defaultBinding = manager.findDefault("pkg").valueOrSkip();
      const namespaceBinding = manager.findNamespace("pkg").valueOrSkip();
      expectType<Equal<typeof defaultBinding, import("comorph").ImportBindingHandle>>();
      expectType<Equal<typeof namespaceBinding, import("comorph").ImportBindingHandle>>();
      defaultBinding.remove().valueOrSkip();
      namespaceBinding.kind();
      manager.removeDeclaration("legacy-pkg");
    });
});

const readonlyQuery = querySource("target({ poolOptions: true })", {
  filePath: "input.ts",
  language: "jsLike",
});
const readonlyMatched = readonlyQuery.find(objectProperty`poolOptions: ${capture("value")}`);
const hasReadonlyMatch = readonlyMatched.some();
const readonlyMatchCount = readonlyMatched.count();
expectType<Equal<typeof hasReadonlyMatch, boolean>>();
expectType<Equal<typeof readonlyMatchCount, number>>();
readonlyMatched.forEach(({ value }) => {
  expectType<Equal<typeof value, ExpressionCapture>>();
});
readonlyQuery.find(objectProperty`poolOptions: ${capture("value")}`).forEach(({ property }) => {
  expectType<Equal<ReturnType<typeof property.staticPath>, import("comorph").StaticPathResult>>();
});

const stringBuilder = expr`value(${"text"})`;
expectType<Equal<typeof stringBuilder, import("@comorph/types").TemplateNode>>();
const nodeInput: NodeInput = arrayValue([1, stringBuilder]);
void nodeInput;
void objectValue([property("enabled", true), spread(expr`options`)]);

declare const language: LanguageAdapter;
void language.id;
void language.parse;

declare const callNode: PublicNodeCapture;
callArgs(callNode).append(expr`options`);
func(callNode)
  .params()
  .append(expr`options`);

declare const props: import("comorph").JsxPropsCapture;
jsxProps(props).set("variant", "contained");

// @ts-expect-error A nested node capture requires a pattern.
capture.node("node", capture("not-a-pattern"));

// @ts-expect-error Capture descriptors are not runtime capture values.
object(capture.objectLike("config"));
