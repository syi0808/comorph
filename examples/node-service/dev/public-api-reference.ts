import {
  arrayElements,
  arrayExpr,
  arrayValue,
  call,
  callArgs,
  callValue,
  capture,
  decl,
  exportDecl,
  expr,
  func,
  identifier,
  importDecl,
  imports,
  jsx,
  jsxChildren,
  jsxProps,
  literal,
  object,
  objectExpr,
  objectProperty,
  objectValue,
  policy,
  property,
  spread,
  stmt,
} from "comorph";
import type {
  ArgumentListCapture,
  BindingReference,
  EditContext,
  CallNode,
  ExportDeclarationNode,
  FileSelector,
  ImportDeclarationNode,
  JsxPropsCapture,
  MemberNode,
  NodeCapture,
  NodeListCapture,
  ObjectPropertyCapture,
  ReferenceCapture,
  SourceQueryRoot,
  SymbolContext,
  PathTakeResult,
  VariableDeclarationNode,
} from "comorph";
import type { WatchHandle, RunCodebaseResult } from "@comorph/runner";

// These patterns are a compact reference for the less common authoring profiles.
// They are parsed when the example is loaded and used by the static API coverage gate.
export const referencePatterns = [
  call`target(${capture.expression("expression")})`,
  expr`${capture.node("node", objectExpr`{ value: ${capture("value")} }`)}`,
  stmt`${capture.statement("statement")}`,
  decl`${capture.declaration("declaration")}`,
  arrayExpr`[${capture.elements("elements")}]`,
  jsx`<View ${capture.props("props")} />`,
  importDecl`import { ${capture.imports("imports")} } from "pkg"`,
  exportDecl`export { ${capture.exports("exports")} }`,
  objectProperty`value: ${capture("propertyValue")}`,
  call`optional(${capture.optional("optional", capture.literal("inner"))})`,
  call`many(${capture.many("many", capture.identifier("item"))})`,
  call`fn(${capture.args("args")})`,
  decl`function fn(${capture.params("params")}) { ${capture.body("body")} }`,
  call`${capture.reference("target")}()`,
  call`${capture.callee("callee")}()`,
  jsx.element`<${capture.jsxTag("tag")}>`,
  expr`${capture.memberObject("memberObject")}.property`,
  expr`member.${capture.memberProperty("memberProperty")}`,
  importDecl`import { ${capture.importSpecifier("imported")} } from "pkg"`,
  exportDecl`export { ${capture.exportSpecifier("exported")} }`,
] as const;

export const referenceValues = [
  identifier("value"),
  literal("text"),
  objectValue({ enabled: true }),
  objectValue([property("enabled", true), spread(identifier("options"))]),
  arrayValue([1, false]),
  callValue("factory", [null]),
  expr`factory()`,
  policy.conservative,
  policy.balanced,
  policy.aggressive,
] as const;

export function referenceNodeApi(
  node: NodeCapture,
  list: NodeListCapture,
  argsCapture: ArgumentListCapture,
  propsCapture: JsxPropsCapture,
  propertyCapture: ObjectPropertyCapture,
): void {
  void node.kind();
  void node.language();
  void node.raw();
  void node.span();
  void node.text();
  void node.parent();
  void node.ancestors();
  void node.children();
  void node.is("Identifier");
  void node.as("Identifier");
  void node.structurallyEquals(node);
  void list.at(0);

  const args = callArgs(argsCapture);
  void args.get(0);
  void args.take(0);
  args.set(0, literal(1));
  args.append(literal(2));
  args.remove(1);
  argsCapture.setDefault(0, null);
  void argsCapture.rest(1);

  const elements = arrayElements(list);
  void elements.get(0);
  void elements.take(0);
  elements.set(0, literal(1));
  elements.append(literal(2));
  elements.remove(1);
  elements.replaceAll(elements.items);

  const props = jsxProps(propsCapture);
  void props.get("tone");
  void props.take("tone");
  props.set("tone", "brand");
  props.remove("disabled");
  void props.has("tone");

  const children = jsxChildren(node);
  void children.get(0);
  void children.take(0);
  children.set(0, jsx`<Child />`);
  children.append(jsx`<Child />`);
  children.remove(1);

  const fn = func(node);
  void fn.params().get(0);
  fn.params().append(identifier("options"));
  fn.params().remove(0);
  fn.body().prepend(stmt`initialize();`);
  fn.rename("renamed");
  void fn.isAsync();
  void fn.isGenerator();

  const editor = object(node);
  void editor.get("value");
  void editor.take("value");
  editor.set("value", true);
  void editor.trySet("value", false);
  void editor.remove("value");
  void editor.has("value");
  void editor.raw();
  editor.move("before", "after");
  editor.movePaths({ before: "after" });
  editor.rename("before", "after");
  void editor.entries();

  const manager = imports();
  manager.addDefault("runtime", "pkg");
  manager.addNamed("named", "pkg");
  manager.removeNamed("old", "pkg");
  manager.moveNamed({ imported: "old", from: "pkg", to: "next-pkg" });
  manager.renameNamed({ imported: "old", source: "pkg", newImported: "next" });
  manager.changeSource({ from: "pkg", to: "next-pkg" });

  void propertyCapture.key();
  void propertyCapture.value();
  propertyCapture.rename("renamed");
  propertyCapture.setValue(true);
  propertyCapture.remove();
  void propertyCapture.parentObject();

  node.before(stmt`before();`);
  node.after(stmt`after();`);
  node.replaceWith(expr`replacement`);
  node.remove();
}

export function referenceCollectionApi(root: SourceQueryRoot): void {
  const collection = root
    .findAll({ kind: "ExpressionStatement" })
    .filter((node) => node.kind() === "ExpressionStatement")
    .map((node) => node.parent() ?? node);
  collection.forEach((node) => void node.span());
  void collection.first();
  void collection.at(0);
  collection.replaceWith((node) => node);
  collection.remove();
}

export function referenceSelectorApi(files: FileSelector): void {
  files
    .js()
    .use(policy.conservative)
    .findNode({ kind: "ExpressionStatement" })
    .edit(({ node }) => void node.kind());
  void files.jsx();
}

export function referenceTypedNodeApi(
  callNode: CallNode,
  member: MemberNode,
  variable: VariableDeclarationNode,
  exported: ExportDeclarationNode,
  imported: ImportDeclarationNode,
): void {
  void callNode.callee();
  void callNode.args();
  void callNode.isCalled("target");
  void callNode.importedFrom("pkg", "target");
  void member.object();
  void member.property();
  void member.computed();
  void member.path();
  void variable.declarationKind();
  void variable.declarators();
  void exported.source();
  void exported.specifiers();
  void imported.source();
  void imported.specifiers();
}

export function referenceSemanticApi(
  reference: ReferenceCapture,
  binding: BindingReference,
  symbols: SymbolContext,
): void {
  void reference.name();
  reference.rename("renamed");
  reference.replaceName("renamed");
  reference.replaceImport({ to: "next-package", imported: "renamed" });
  void reference.binding();
  void reference.importedFrom("pkg", "named");
  void reference.importedAsDefaultFrom("pkg");
  void reference.importedAsNamespaceFrom("pkg");
  void reference.isLocalBinding();
  void reference.isGlobal();
  void reference.isShadowed();
  void reference.declaration();
  void reference.references();

  void binding.name();
  void binding.kind();
  void binding.declaration();
  void binding.references();
  void binding.isImport();
  void binding.importBinding();
  void binding.isShadowedAt(reference);
  void symbols.reference("named");
  void symbols.references("named");
}

export function referenceControlAndResultApi(
  context: EditContext<Record<string, never>>,
  result: PathTakeResult,
  declaration: ImportDeclarationNode,
  watch: WatchHandle<RunCodebaseResult>,
  exerciseFailures: boolean,
): void {
  context.diagnostic({
    code: "edit.reference",
    message: "Public diagnostic reference.",
  });
  if (exerciseFailures) {
    context.skip("skip");
    context.review("review");
    context.fail("fail");
  }
  if (result.kind === "value") {
    void result.value();
    void result.valueForAssignment();
    void result.origin();
  } else if (exerciseFailures) {
    result.valueOrSkip();
    result.valueOrReview();
    result.valueOrFail();
  }
  declaration.addNamespace("namespaceImport");
  declaration.removeIfEmpty();
  void watch.initial;
  void watch.latest;
  void watch.close();
}
