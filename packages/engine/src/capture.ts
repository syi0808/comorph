import {
  captureRuntime,
  getCaptureRuntime,
  type RuntimeCaptureCarrier,
  type RuntimeCaptureData,
} from "@comorph/ast";
import {
  FailEditSignal,
  getCurrentEditSession,
  ReviewEditSignal,
  SkipEditSignal,
} from "@comorph/edit";
import type {
  ArgumentListCapture,
  BindingReference,
  ExpressionCapture,
  ListEditResult,
  NodeCapture,
  NodeInput,
  NodeListCapture,
  ObjectLikeCapture,
  ObjectPropertyCapture,
  StaticPathResult,
  OptionalCapture,
  PropertyEditResult,
  ReplaceImportInput,
  ReferenceCapture,
  SourceFile,
  Span,
} from "@comorph/types";

export class RuntimeNodeListCapture<RawNode>
  implements
    ArgumentListCapture<RawNode>,
    NodeListCapture<RuntimeExpressionCapture<RawNode>>,
    RuntimeCaptureCarrier<RawNode>
{
  readonly listBrand = true as const;
  readonly items: readonly RuntimeExpressionCapture<RawNode>[];
  readonly [captureRuntime]: RuntimeCaptureData<RawNode>;
  private pendingItems?: NodeInput[];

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

  set(index: number, value: NodeInput): void {
    if (index < 0 || index > this.editItems().length) {
      throw new RangeError(`Call argument index ${index} is not contiguous.`);
    }
    const items = this.editItems();
    if (index === items.length) items.push(value);
    else items[index] = value;
    this.queueEdit();
  }

  replace(index: number, value: NodeInput): ListEditResult {
    if (this.editItems()[index] === undefined) return listEditResult("missing", index);
    this.editItems()[index] = value;
    this.queueEdit();
    return listEditResult("ok", index);
  }

  setDefault(index: number, value: NodeInput): void {
    if (this.editItems()[index] !== undefined) return;
    this.set(index, value);
  }

  append(value: NodeInput): void {
    this.editItems().push(value);
    this.queueEdit();
  }

  remove(index: number): ListEditResult {
    if (this.editItems()[index] === undefined) return listEditResult("missing", index);
    this.editItems().splice(index, 1);
    this.queueEdit();
    return listEditResult("ok", index);
  }

  rest(start: number): readonly RuntimeExpressionCapture<RawNode>[] {
    return this.items.slice(start);
  }

  private editItems(): NodeInput[] {
    this.pendingItems ??= [...this.items] as unknown as NodeInput[];
    return this.pendingItems;
  }

  private queueEdit(): void {
    const range = callArgumentRange(this.node, this[captureRuntime]);
    if (range === undefined) {
      throw new TypeError("Call expression has no editable argument range.");
    }
    const replacement = this.editItems().map(nodeInputSource).join(", ");
    const session = getCurrentEditSession();
    const existing = session.commands.find(
      (command) =>
        command.kind === "source.replace" &&
        command.range.start === range.start &&
        command.range.end === range.end,
    );
    if (existing?.kind === "source.replace") existing.replacement = replacement;
    else session.addCommand({ kind: "source.replace", range, replacement });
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

  value(): unknown {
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

export class RuntimeObjectPropertyCapture<RawNode>
  extends RuntimeNodeCapture<RawNode>
  implements ObjectPropertyCapture<RawNode>
{
  readonly objectPropertyBrand = true as const;

  key(): string | undefined {
    const adapter = this[captureRuntime].adapter;
    if (!adapter.isProperty(this.node) || adapter.propertyComputed(this.node)) return undefined;
    const key = adapter.propertyKey(this.node);
    if (key === undefined) return undefined;
    return adapter.identifierName(key) ?? adapter.stringLiteralValue(key);
  }

  override value(): RuntimeExpressionCapture<RawNode> {
    const runtime = this[captureRuntime];
    const value = runtime.adapter.propertyValue(this.node);
    if (value === undefined) throw new TypeError("The captured node is not an object property.");
    return new RuntimeExpressionCapture(value, this.file, runtime);
  }

  override rename(newKey: string): PropertyEditResult {
    const runtime = this[captureRuntime];
    this.assertStaticKey();
    const keyNode = runtime.adapter.propertyKey(this.node);
    const span = keyNode === undefined ? undefined : runtime.adapter.span(keyNode);
    if (span === undefined) throw new TypeError("Object property key has no source range.");
    const range = runtime.sourceIndex.toPatchRange(span);
    const original = runtime.sourceIndex.text(range);
    const replacement = formatPropertyKeyLike(newKey, original);
    if (runtime.adapter.propertyShorthand(this.node)) {
      getCurrentEditSession().addCommand({
        kind: "source.replace",
        range: runtime.sourceIndex.toPatchRange(
          runtime.adapter.span(this.node) ??
            (() => {
              throw new TypeError("Object property has no source range.");
            })(),
        ),
        replacement: `${replacement}: ${original}`,
      });
      return propertyEditResult();
    }
    getCurrentEditSession().addCommand({
      kind: "source.replace",
      range,
      replacement,
    });
    return propertyEditResult();
  }

  setValue(value: NodeInput): PropertyEditResult {
    this.assertStaticKey();
    this.value().replaceWith(value);
    return propertyEditResult();
  }

  override remove(): PropertyEditResult {
    const runtime = this[captureRuntime];
    this.assertStaticKey();
    const parent = runtime.parentMap?.parentOf(this.node);
    if (parent === undefined || !runtime.adapter.isObjectExpression(parent)) {
      throw new TypeError("Object property has no parent object.");
    }
    const members = runtime.adapter.objectMembers(parent);
    const index = members.findIndex((member) => member.node === this.node);
    const ownSpan = runtime.adapter.span(this.node);
    if (index < 0 || ownSpan === undefined)
      throw new TypeError("Object property has no source range.");
    const own = runtime.sourceIndex.toPatchRange(ownSpan);
    const next = members[index + 1];
    const previous = members[index - 1];
    let range = own;
    if (next !== undefined) {
      const span = runtime.adapter.span(next.node);
      if (span !== undefined) {
        range = { start: own.start, end: runtime.sourceIndex.toPatchRange(span).start };
      }
    } else if (previous !== undefined) {
      const span = runtime.adapter.span(previous.node);
      if (span !== undefined) {
        range = { start: runtime.sourceIndex.toPatchRange(span).end, end: own.end };
      }
    }
    getCurrentEditSession().addCommand({ kind: "source.replace", range, replacement: "" });
    return propertyEditResult();
  }

  parentObject(): ObjectLikeCapture<RawNode> {
    const runtime = this[captureRuntime];
    const parent = runtime.parentMap?.parentOf(this.node);
    if (parent === undefined || !runtime.adapter.isObjectExpression(parent)) {
      throw new TypeError("Object property has no parent object.");
    }
    return new RuntimeExpressionCapture(parent, this.file, runtime);
  }

  staticPath(): StaticPathResult {
    const runtime = this[captureRuntime];
    const segments: string[] = [];
    let property: RawNode = this.node;

    while (true) {
      if (!runtime.adapter.isProperty(property) || runtime.adapter.propertyComputed(property)) {
        return { kind: "unknown" };
      }
      const keyNode = runtime.adapter.propertyKey(property);
      const key =
        keyNode === undefined
          ? undefined
          : (runtime.adapter.identifierName(keyNode) ??
            runtime.adapter.stringLiteralValue(keyNode));
      if (key === undefined) return { kind: "unknown" };

      const object = runtime.parentMap?.parentOf(property);
      if (object === undefined || !runtime.adapter.isObjectExpression(object)) {
        return { kind: "unknown" };
      }
      const members = runtime.adapter.objectMembers(object);
      if (members.some((member) => member.kind === "spread")) return { kind: "unknown" };
      const duplicates = members.filter((member) => {
        if (member.kind !== "property" || member.computed) return false;
        return (
          (runtime.adapter.identifierName(member.key) ??
            runtime.adapter.stringLiteralValue(member.key)) === key
        );
      });
      if (duplicates.length > 1) return { kind: "ambiguous" };
      segments.unshift(key);

      const container = runtime.parentMap?.parentOf(object);
      if (
        container === undefined ||
        !runtime.adapter.isProperty(container) ||
        runtime.adapter.propertyValue(container) !== object
      ) {
        return { kind: "value", value: segments.join(".") };
      }
      property = container;
    }
  }

  private assertStaticKey(): void {
    if (this.key() !== undefined) return;
    throw new ReviewEditSignal({
      code: "object.computed-property",
      severity: "review",
      message: "Computed object properties cannot be edited safely.",
      confidence: "needs-review",
    });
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

  replaceName(name: string): void {
    assertIdentifier(name);
    this.replaceWith(template(name));
  }

  replaceImport(input: ReplaceImportInput): void {
    const binding = this.resolvedBinding?.importBinding();
    const declaration = this.resolvedBinding?.declaration();
    if (binding === undefined || declaration === undefined) {
      throw new TypeError("replaceImport() requires an imported reference.");
    }
    const importDeclaration = declaration.parent();
    const adapter = this[captureRuntime].adapter;
    if (importDeclaration === undefined || !adapter.isImportDeclaration(importDeclaration.raw())) {
      throw new TypeError("The import declaration could not be resolved.");
    }
    const imported = input.imported ?? binding.imported;
    const local =
      input.local ??
      (input.preserveLocalName === true
        ? binding.local
        : imported === "default" || imported === "*"
          ? binding.local
          : imported);
    assertIdentifier(local);
    const replacementBinding: ImportSpecifierState =
      imported === "default"
        ? { kind: "default", imported, local }
        : imported === "*"
          ? { kind: "namespace", imported, local }
          : { kind: "named", imported, local };
    const states = adapter
      .importSpecifiers(importDeclaration.raw())
      .map((specifier) => importSpecifierState(specifier, adapter))
      .filter((state): state is ImportSpecifierState => state !== undefined);
    const targetIndex = adapter
      .importSpecifiers(importDeclaration.raw())
      .findIndex((specifier) => specifier === declaration.raw());
    if (
      targetIndex < 0 ||
      states.length !== adapter.importSpecifiers(importDeclaration.raw()).length
    ) {
      throw new TypeError("The imported binding could not be reconstructed.");
    }

    let replacement: string;
    if (input.to === binding.source) {
      states[targetIndex] = replacementBinding;
      replacement = serializeImport(input.to, states);
    } else {
      const remaining = states.filter((_, index) => index !== targetIndex);
      replacement = [
        ...(remaining.length === 0 ? [] : [serializeImport(binding.source, remaining)]),
        serializeImport(input.to, [replacementBinding]),
      ].join("\n");
    }
    importDeclaration.replaceWith(template(replacement));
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

function propertyEditResult(): PropertyEditResult {
  return {
    kind: "ok",
    valueOrSkip() {},
    valueOrReview() {},
    valueOrFail() {},
  };
}

function assertIdentifier(name: string): void {
  if (!/^[$_\p{ID_Start}][$_\u200C\u200D\p{ID_Continue}]*$/u.test(name)) {
    throw new TypeError(`Invalid JavaScript identifier: ${name}`);
  }
}

function formatPropertyKeyLike(key: string, original: string): string {
  if (original.startsWith("'")) return `'${key.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;
  if (original.startsWith('"')) return JSON.stringify(key);
  return /^[$_\p{ID_Start}][$_\u200C\u200D\p{ID_Continue}]*$/u.test(key)
    ? key
    : JSON.stringify(key);
}

function nodeInputSource(value: NodeInput): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if ("nodeInputBrand" in value && value.nodeInputBrand === "template") return value.source;
  if ("valueForAssignment" in value) {
    return nodeInputSource(value.valueForAssignment() as NodeInput);
  }
  return (value as NodeCapture).text();
}

function callArgumentRange<RawNode>(
  node: RawNode,
  runtime: RuntimeCaptureData<RawNode>,
): { start: number; end: number } | undefined {
  const span = runtime.adapter.span(node);
  if (span === undefined) return undefined;
  let range;
  try {
    range = runtime.sourceIndex.toPatchRange(span);
  } catch {
    return undefined;
  }
  const source = runtime.sourceIndex.text(range);
  const open = source.indexOf("(");
  const close = source.lastIndexOf(")");
  return open < 0 || close < open
    ? undefined
    : { start: range.start + open + 1, end: range.start + close };
}

function listEditResult(kind: "ok" | "missing", index: number): ListEditResult {
  const diagnostic = {
    code: "edit.argument-missing" as const,
    message: `Call argument ${index} does not exist.`,
    confidence: "safe" as const,
  };
  return {
    kind,
    valueOrSkip() {
      if (kind === "missing") throw new SkipEditSignal({ ...diagnostic, severity: "skipped" });
    },
    valueOrReview() {
      if (kind === "missing") {
        throw new ReviewEditSignal({
          ...diagnostic,
          severity: "review",
          confidence: "needs-review",
        });
      }
    },
    valueOrFail() {
      if (kind === "missing") {
        throw new FailEditSignal({ ...diagnostic, severity: "failed", confidence: "unsafe" });
      }
    },
  };
}

interface ImportEditState {
  source: string;
  defaultLocal?: string;
  namespaceLocal?: string;
  named: { imported: string; local: string }[];
}

interface ImportSpecifierState {
  kind: "default" | "named" | "namespace";
  imported: string;
  local: string;
}

function importSpecifierState<RawNode>(
  node: RawNode,
  adapter: RuntimeCaptureData<RawNode>["adapter"],
): ImportSpecifierState | undefined {
  const kind = adapter.importSpecifierKind?.(node);
  const local = adapter.importSpecifierLocalName?.(node);
  if (kind === undefined || local === undefined) return undefined;
  const imported =
    kind === "default"
      ? "default"
      : kind === "namespace"
        ? "*"
        : adapter.importSpecifierImportedName?.(node);
  return imported === undefined ? undefined : { kind, imported, local };
}

function serializeImport(source: string, states: readonly ImportSpecifierState[]): string {
  const bindings: string[] = [];
  const defaultBinding = states.find((state) => state.kind === "default");
  const namespaceBinding = states.find((state) => state.kind === "namespace");
  const named = states.filter((state) => state.kind === "named");
  if (defaultBinding !== undefined) bindings.push(defaultBinding.local);
  if (namespaceBinding !== undefined) bindings.push(`* as ${namespaceBinding.local}`);
  if (named.length > 0) {
    bindings.push(
      `{ ${named
        .map((state) =>
          state.imported === state.local ? state.imported : `${state.imported} as ${state.local}`,
        )
        .join(", ")} }`,
    );
  }
  return `import ${bindings.join(", ")} from ${JSON.stringify(source)};`;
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
