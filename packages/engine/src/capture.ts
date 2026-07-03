import {
  captureRuntime,
  getCaptureRuntime,
  type RuntimeCaptureCarrier,
  type RuntimeCaptureData,
} from "@comorph/ast";
import { getCurrentEditSession } from "@comorph/edit";
import type {
  BindingReference,
  ExpressionCapture,
  NodeCapture,
  NodeInput,
  NodeListCapture,
  ObjectLikeCapture,
  OptionalCapture,
  ReferenceCapture,
  SourceFile,
  Span,
} from "@comorph/types";

export class RuntimeNodeListCapture<RawNode>
  implements NodeListCapture<RuntimeExpressionCapture<RawNode>>, RuntimeCaptureCarrier<RawNode>
{
  readonly listBrand = true as const;
  readonly items: readonly RuntimeExpressionCapture<RawNode>[];
  readonly [captureRuntime]: RuntimeCaptureData<RawNode>;

  constructor(
    nodes: readonly RawNode[],
    readonly file: SourceFile<RawNode>,
    readonly node: RawNode,
    runtime: RuntimeCaptureData<RawNode>,
  ) {
    this[captureRuntime] = runtime;
    this.items = nodes.map((node) => new RuntimeExpressionCapture(node, file, runtime));
  }

  at(index: number): RuntimeExpressionCapture<RawNode> | undefined {
    return this.items.at(index);
  }
}

export class RuntimeOptionalCapture<T> implements OptionalCapture<T> {
  constructor(readonly value: T | undefined) {}
}

export class RuntimeNodeCapture<RawNode>
  implements NodeCapture<RawNode>, RuntimeCaptureCarrier<RawNode>
{
  readonly [captureRuntime]: RuntimeCaptureData<RawNode>;
  private pendingImportState?: ImportEditState;

  constructor(
    readonly node: RawNode,
    readonly file: SourceFile<RawNode>,
    runtime: RuntimeCaptureData<RawNode>,
  ) {
    this[captureRuntime] = runtime;
  }

  kind(): string {
    return this[captureRuntime].adapter.kind(this.node);
  }

  language(): string {
    if (/\.(?:mts|cts|ts|tsx)$/.test(this.file.path)) return "typescript";
    if (/\.(?:mjs|cjs|js|jsx)$/.test(this.file.path)) return "javascript";
    return this.file.path.split(".").at(-1) ?? "unknown";
  }

  raw(): RawNode {
    return this.node;
  }

  span(): Span | undefined {
    return this[captureRuntime].adapter.span(this.node);
  }

  text(): string {
    const span = this.span();
    if (span === undefined) return "";
    try {
      const runtime = this[captureRuntime];
      return runtime.sourceIndex.text(runtime.sourceIndex.toPatchRange(span));
    } catch {
      return "";
    }
  }

  parent(): NodeCapture<RawNode> | undefined {
    const runtime = this[captureRuntime];
    const parent = runtime.parentMap?.parentOf(this.node);
    return parent === undefined ? undefined : new RuntimeNodeCapture(parent, this.file, runtime);
  }

  ancestors(): NodeCapture<RawNode>[] {
    const result: NodeCapture<RawNode>[] = [];
    let current = this.parent();
    while (current !== undefined) {
      result.push(current);
      current = current.parent();
    }
    return result;
  }

  children(): NodeCapture<RawNode>[] {
    const runtime = this[captureRuntime];
    const children = runtime.parentMap?.childrenOf(this.node) ?? [
      ...runtime.adapter.children(this.node),
    ];
    return children.map((child) => new RuntimeNodeCapture(child, this.file, runtime));
  }

  is(kind: string): boolean {
    return this.kind() === kind;
  }

  as<T extends NodeCapture<RawNode>>(kind: string): T | undefined {
    return this.is(kind) ? (this as unknown as T) : undefined;
  }

  name(): string | RuntimeNodeCapture<RawNode> | undefined {
    const adapter = this[captureRuntime].adapter;
    const identifier = adapter.identifierName(this.node);
    if (identifier !== undefined) return identifier;
    const functionId = adapter.functionId?.(this.node);
    return functionId === undefined ? undefined : this.wrap(functionId);
  }

  rename(name: string): void {
    assertIdentifier(name);
    this.replaceWith(template(name));
  }

  binding(): BindingReference<RawNode> | undefined {
    return undefined;
  }

  value(): string | number | boolean | null {
    const value = this[captureRuntime].adapter.literalValue(this.node);
    if (value === undefined) {
      throw new TypeError("The node is not a supported literal.");
    }
    return value;
  }

  callee(): RuntimeNodeCapture<RawNode> {
    const callee = this[captureRuntime].adapter.callCallee(this.node);
    if (callee === undefined) throw new TypeError("The node is not a call.");
    return this.wrap(callee);
  }

  args(): RuntimeNodeListCapture<RawNode> {
    const adapter = this[captureRuntime].adapter;
    if (!adapter.isCallExpression(this.node)) {
      throw new TypeError("The node is not a call.");
    }
    return new RuntimeNodeListCapture(
      adapter.callArguments(this.node),
      this.file,
      this.node,
      this[captureRuntime],
    );
  }

  isCalled(name: string): boolean {
    const adapter = this[captureRuntime].adapter;
    const callee = adapter.callCallee(this.node);
    if (callee === undefined) return false;
    return adapter.identifierName(callee) === name || memberPath(callee, adapter) === name;
  }

  importedFrom(source: string, imported?: string): boolean {
    const runtime = this[captureRuntime];
    const callee = runtime.adapter.callCallee(this.node);
    if (callee === undefined) return false;
    const bindingNode = memberBindingNode(callee, runtime.adapter);
    const local = runtime.adapter.identifierName(bindingNode);
    if (local === undefined) return false;
    let ancestor = runtime.parentMap?.parentOf(callee);
    while (ancestor !== undefined && !runtime.adapter.isProgram(ancestor)) {
      if (runtime.adapter.scopeBindings?.(ancestor)?.includes(local)) {
        return false;
      }
      ancestor = runtime.parentMap?.parentOf(ancestor);
    }
    for (const node of walkNodes(this.file.ast, runtime.adapter)) {
      if (!runtime.adapter.isImportDeclaration(node)) continue;
      if (
        runtime.adapter.importDeclarationKind?.(node) === "type" ||
        runtime.adapter.importSource(node) !== source
      ) {
        continue;
      }
      for (const specifier of runtime.adapter.importSpecifiers(node)) {
        if (runtime.adapter.importSpecifierIsTypeOnly?.(specifier) === true) {
          continue;
        }
        if (runtime.adapter.importSpecifierLocalName?.(specifier) !== local) {
          continue;
        }
        const kind = runtime.adapter.importSpecifierKind?.(specifier);
        const importedName =
          kind === "default"
            ? "default"
            : kind === "namespace"
              ? memberPath(callee, runtime.adapter)?.split(".").at(-1)
              : runtime.adapter.importSpecifierImportedName?.(specifier);
        return imported === undefined || imported === importedName;
      }
    }
    return false;
  }

  object(): RuntimeNodeCapture<RawNode> {
    const object = this[captureRuntime].adapter.memberObject(this.node);
    if (object === undefined) throw new TypeError("The node is not a member.");
    return this.wrap(object);
  }

  property(): RuntimeNodeCapture<RawNode> {
    const property = this[captureRuntime].adapter.memberProperty(this.node);
    if (property === undefined) throw new TypeError("The node is not a member.");
    return this.wrap(property);
  }

  computed(): boolean {
    return this[captureRuntime].adapter.memberComputed(this.node);
  }

  path(): string | undefined {
    return memberPath(this.node, this[captureRuntime].adapter);
  }

  params(): RuntimeNodeListCapture<RawNode> {
    const adapter = this[captureRuntime].adapter;
    if (adapter.isFunction?.(this.node) !== true) {
      throw new TypeError("The node is not a function.");
    }
    return new RuntimeNodeListCapture(
      adapter.functionParams?.(this.node) ?? [],
      this.file,
      this.node,
      this[captureRuntime],
    );
  }

  body(): RuntimeNodeCapture<RawNode> {
    const body = this[captureRuntime].adapter.functionBody?.(this.node);
    if (body === undefined) throw new TypeError("The node is not a function.");
    return this.wrap(body);
  }

  isAsync(): boolean {
    return this[captureRuntime].adapter.functionAsync?.(this.node) === true;
  }

  isGenerator(): boolean {
    return this[captureRuntime].adapter.functionGenerator?.(this.node) === true;
  }

  declarationKind(): "const" | "let" | "var" {
    const kind = this[captureRuntime].adapter.variableDeclarationKind?.(this.node);
    if (kind === undefined) {
      throw new TypeError("The node is not a variable declaration.");
    }
    return kind;
  }

  declarators(): RuntimeNodeCapture<RawNode>[] {
    return (this[captureRuntime].adapter.variableDeclarators?.(this.node) ?? []).map((node) =>
      this.wrap(node),
    );
  }

  source(): string | undefined {
    const adapter = this[captureRuntime].adapter;
    return adapter.isImportDeclaration(this.node)
      ? adapter.importSource(this.node)
      : adapter.exportSource?.(this.node);
  }

  specifiers(): RuntimeNodeCapture<RawNode>[] {
    const adapter = this[captureRuntime].adapter;
    const specifiers = adapter.isImportDeclaration(this.node)
      ? adapter.importSpecifiers(this.node)
      : (adapter.exportSpecifiers?.(this.node) ?? []);
    return specifiers.map((node) => this.wrap(node));
  }

  addNamed(imported: string, local = imported): void {
    assertIdentifier(imported);
    assertIdentifier(local);
    const state = this.importEditState();
    if (!state.named.some((item) => item.imported === imported && item.local === local)) {
      state.named.push({ imported, local });
      this.queueImportEdit(state);
    }
  }

  addDefault(local: string): void {
    assertIdentifier(local);
    const state = this.importEditState();
    if (state.defaultLocal !== undefined && state.defaultLocal !== local) {
      throw new TypeError("The import already has a default binding.");
    }
    state.defaultLocal = local;
    this.queueImportEdit(state);
  }

  addNamespace(local: string): void {
    assertIdentifier(local);
    const state = this.importEditState();
    if (state.named.length > 0) {
      throw new TypeError("A namespace import cannot be combined with named imports.");
    }
    state.namespaceLocal = local;
    this.queueImportEdit(state);
  }

  removeIfEmpty(): void {
    const adapter = this[captureRuntime].adapter;
    if (
      adapter.isImportDeclaration(this.node) &&
      adapter.importSpecifiers(this.node).length === 0
    ) {
      this.remove();
    }
  }

  replaceWith(value: NodeInput): void {
    getCurrentEditSession().addCommand({
      kind: "node.replace",
      target: this,
      value,
    });
  }

  remove(): void {
    getCurrentEditSession().addCommand({
      kind: "node.remove",
      target: this,
    });
  }

  before(value: NodeInput): void {
    getCurrentEditSession().addCommand({
      kind: "node.insert-before",
      target: this,
      value,
    });
  }

  after(value: NodeInput): void {
    getCurrentEditSession().addCommand({
      kind: "node.insert-after",
      target: this,
      value,
    });
  }

  structurallyEquals(other: NodeCapture<RawNode>): boolean {
    const otherRuntime = getCaptureRuntime<RawNode>(other);
    return (
      otherRuntime !== undefined &&
      structurallyEqual(this.node, this[captureRuntime], other.raw(), otherRuntime)
    );
  }

  private wrap(node: RawNode): RuntimeNodeCapture<RawNode> {
    return new RuntimeNodeCapture(node, this.file, this[captureRuntime]);
  }

  private importEditState(): ImportEditState {
    if (this.pendingImportState !== undefined) return this.pendingImportState;
    const adapter = this[captureRuntime].adapter;
    if (!adapter.isImportDeclaration(this.node)) {
      throw new TypeError("The node is not an import declaration.");
    }
    const source = adapter.importSource(this.node);
    if (source === undefined) throw new TypeError("Import source is missing.");
    const state: ImportEditState = { source, named: [] };
    for (const specifier of adapter.importSpecifiers(this.node)) {
      const kind = adapter.importSpecifierKind?.(specifier);
      const local = adapter.importSpecifierLocalName?.(specifier);
      if (kind === undefined || local === undefined) continue;
      if (kind === "default") state.defaultLocal = local;
      if (kind === "namespace") state.namespaceLocal = local;
      if (kind === "named") {
        const imported = adapter.importSpecifierImportedName?.(specifier);
        if (imported !== undefined) state.named.push({ imported, local });
      }
    }
    this.pendingImportState = state;
    return state;
  }

  private queueImportEdit(state: ImportEditState): void {
    const bindings: string[] = [];
    if (state.defaultLocal !== undefined) bindings.push(state.defaultLocal);
    if (state.namespaceLocal !== undefined) {
      bindings.push(`* as ${state.namespaceLocal}`);
    }
    if (state.named.length > 0) {
      bindings.push(
        `{ ${state.named
          .map((item) =>
            item.imported === item.local ? item.imported : `${item.imported} as ${item.local}`,
          )
          .join(", ")} }`,
      );
    }
    const value = template(`import ${bindings.join(", ")} from ${JSON.stringify(state.source)};`);
    const existing = getCurrentEditSession().commands.find(
      (command) => command.kind === "node.replace" && command.target === this,
    );
    if (existing?.kind === "node.replace") {
      existing.value = value;
    } else {
      this.replaceWith(value);
    }
  }
}

export class RuntimeExpressionCapture<RawNode>
  extends RuntimeNodeCapture<RawNode>
  implements ExpressionCapture<RawNode>, ObjectLikeCapture<RawNode>
{
  readonly objectLikeBrand = true as const;
  readonly statementBrand = true as const;
  readonly declarationBrand = true as const;
  readonly identifierBrand = true as const;
  readonly literalBrand = true as const;

  expression(): RawNode {
    return this.node;
  }

  override name(): string {
    return this[captureRuntime].adapter.identifierName(this.node) ?? "";
  }

  override rename(name: string): void {
    assertIdentifier(name);
    this.replaceWith(template(name));
  }

  override binding(): undefined {
    return undefined;
  }

  override value(): string | number | boolean | null {
    const value = this[captureRuntime].adapter.literalValue(this.node);
    if (value === undefined) {
      throw new TypeError("The captured node is not a supported literal.");
    }
    return value;
  }
}

export class RuntimeReferenceCapture<RawNode>
  extends RuntimeNodeCapture<RawNode>
  implements ReferenceCapture<RawNode>
{
  readonly referenceBrand = true as const;
  readonly identifierBrand = true as const;

  constructor(
    node: RawNode,
    file: SourceFile<RawNode>,
    runtime: RuntimeCaptureData<RawNode>,
    private readonly referenceName: string,
    private readonly resolvedBinding: BindingReference<RawNode> | undefined,
    private readonly shadowed: boolean,
  ) {
    super(node, file, runtime);
  }

  override name(): string {
    return this.referenceName;
  }

  expression(): RawNode {
    return this.node;
  }

  override rename(name: string): void {
    assertIdentifier(name);
    const binding = this.resolvedBinding;
    if (binding === undefined || binding.kind() === "global") {
      this.replaceWith(template(name));
      return;
    }
    const declaration = binding.declaration();
    const targets = [declaration, ...binding.references()].filter(
      (item): item is NodeCapture<RawNode> => item !== undefined,
    );
    const seen = new Set<unknown>();
    for (const target of targets) {
      if (seen.has(target.raw())) continue;
      seen.add(target.raw());
      const replacement =
        target.raw() === declaration?.raw()
          ? importDeclarationReplacement(target, name, this[captureRuntime].adapter)
          : name;
      target.replaceWith(template(replacement));
    }
  }

  override binding(): BindingReference<RawNode> | undefined {
    return this.resolvedBinding;
  }

  override importedFrom(source: string, imported?: string): boolean {
    const binding = this.resolvedBinding?.importBinding();
    if (binding?.source !== source) return false;
    if (imported === undefined || binding.imported === imported) return true;
    return binding.kind === "namespace" && this.referenceName.split(".").at(-1) === imported;
  }

  importedAsDefaultFrom(source: string): boolean {
    const binding = this.resolvedBinding?.importBinding();
    return binding?.source === source && binding.kind === "default";
  }

  importedAsNamespaceFrom(source: string): boolean {
    const binding = this.resolvedBinding?.importBinding();
    return binding?.source === source && binding.kind === "namespace";
  }

  isLocalBinding(): boolean {
    const kind = this.resolvedBinding?.kind();
    return kind !== undefined && kind !== "import" && kind !== "global" && kind !== "unknown";
  }

  isGlobal(): boolean {
    return this.resolvedBinding?.kind() === "global";
  }

  isShadowed(): boolean {
    return this.shadowed;
  }

  declaration() {
    return this.resolvedBinding?.declaration();
  }

  references(): readonly ReferenceCapture<RawNode>[] {
    return this.resolvedBinding?.references() ?? [];
  }
}

function importDeclarationReplacement<RawNode>(
  target: NodeCapture<RawNode>,
  name: string,
  adapter: RuntimeCaptureData<RawNode>["adapter"],
): string {
  const raw = target.raw();
  const kind = adapter.importSpecifierKind?.(raw);
  if (kind === "default") return name;
  if (kind === "namespace") return `* as ${name}`;
  if (kind === "named") {
    const imported = adapter.importSpecifierImportedName?.(raw);
    return imported === undefined || imported === name ? name : `${imported} as ${name}`;
  }
  return name;
}

function template(source: string): import("@comorph/types").TemplateNode {
  return { source, nodeInputBrand: "template" };
}

function assertIdentifier(name: string): void {
  if (!/^[$_\p{ID_Start}][$_\u200C\u200D\p{ID_Continue}]*$/u.test(name)) {
    throw new TypeError(`Invalid JavaScript identifier: ${name}`);
  }
}

interface ImportEditState {
  source: string;
  defaultLocal?: string;
  namespaceLocal?: string;
  named: { imported: string; local: string }[];
}

function memberPath<RawNode>(
  node: RawNode,
  adapter: RuntimeCaptureData<RawNode>["adapter"],
): string | undefined {
  const identifier = adapter.identifierName(node);
  if (identifier !== undefined) return identifier;
  if (!adapter.isMemberExpression(node)) return undefined;
  const object = adapter.memberObject(node);
  const property = adapter.memberProperty(node);
  if (object === undefined || property === undefined) return undefined;
  const objectPath = memberPath(object, adapter);
  if (objectPath === undefined) return undefined;
  if (!adapter.memberComputed(node)) {
    const propertyName = adapter.identifierName(property);
    return propertyName === undefined ? undefined : `${objectPath}.${propertyName}`;
  }
  const propertyValue = adapter.literalValue(property);
  return typeof propertyValue === "string" || typeof propertyValue === "number"
    ? `${objectPath}.${String(propertyValue)}`
    : undefined;
}

function memberBindingNode<RawNode>(
  node: RawNode,
  adapter: RuntimeCaptureData<RawNode>["adapter"],
): RawNode {
  let current = node;
  while (adapter.isMemberExpression(current)) {
    const object = adapter.memberObject(current);
    if (object === undefined) break;
    current = object;
  }
  return current;
}

function* walkNodes<RawNode>(
  root: RawNode,
  adapter: RuntimeCaptureData<RawNode>["adapter"],
): Iterable<RawNode> {
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) continue;
    yield node;
    stack.push(...adapter.children(node));
  }
}

function structurallyEqual<LeftNode, RightNode>(
  left: LeftNode,
  leftRuntime: RuntimeCaptureData<LeftNode>,
  right: RightNode,
  rightRuntime: RuntimeCaptureData<RightNode>,
): boolean {
  const leftAdapter = leftRuntime.adapter;
  const rightAdapter = rightRuntime.adapter;
  if (leftAdapter.kind(left) !== rightAdapter.kind(right)) return false;

  if (leftAdapter.isIdentifier(left) && rightAdapter.isIdentifier(right)) {
    return leftAdapter.identifierName(left) === rightAdapter.identifierName(right);
  }
  if (leftAdapter.isLiteral(left) && rightAdapter.isLiteral(right)) {
    const leftValue = leftAdapter.literalValue(left);
    const rightValue = rightAdapter.literalValue(right);
    if (leftValue !== undefined || rightValue !== undefined) {
      return Object.is(leftValue, rightValue);
    }
  }
  if (
    leftAdapter === (rightAdapter as unknown) &&
    leftAdapter.shallowEqual?.(left, right as unknown as LeftNode) === false
  ) {
    return false;
  }

  const leftChildren = [...leftAdapter.children(left)];
  const rightChildren = [...rightAdapter.children(right)];
  if (leftChildren.length !== rightChildren.length) return false;
  return leftChildren.every((child, index) => {
    const other = rightChildren[index];
    return other !== undefined && structurallyEqual(child, leftRuntime, other, rightRuntime);
  });
}
