import {
  createParentMap,
  createSourceIndex,
  type AstAdapter,
  type ParentMap,
  type SourceIndex,
} from "@comorph/ast";
import type {
  BindingKind,
  BindingReference,
  Capture,
  CaptureMap,
  ImportBinding,
  NodeCapture,
  Pattern,
  ReferenceCapture,
  ReferenceKind,
  ReferencePositionHint,
  SourceFile,
  SymbolContext,
} from "@comorph/types";
import { RuntimeExpressionCapture, RuntimeReferenceCapture } from "./capture.js";
import type { ParserAdapter } from "./runtime-context.js";

export interface MatchResult {
  captures: CaptureMap;
  symbols: SymbolContext;
}

interface CollectedImportBinding<RawNode> extends ImportBinding {
  declaration: RawNode;
}

export function findMatches<RawNode>(
  file: SourceFile<RawNode>,
  parser: ParserAdapter<RawNode>,
  pattern: Pattern,
): MatchResult[] {
  const patternFile = parser.parse({
    path: `__comorph_pattern__.${syntaxExtension(file.path)}`,
    source: patternParseSource(pattern),
    syntax: inferSyntax(file.path),
  }).file;
  const patternRoot = findPatternRoot(patternFile.ast, parser.ast, pattern);
  if (patternRoot === undefined) {
    throw new TypeError(`Pattern could not be compiled: ${pattern.source}`);
  }

  const sourceIndex = createSourceIndex(file.source);
  const imports = collectImports(file, parser.ast);
  const parentMap = createParentMap(file.ast, parser.ast);
  const semanticModel = new SemanticModel(file, parser.ast, sourceIndex, parentMap, imports);
  const results: MatchResult[] = [];

  for (const node of walk(file.ast, parser.ast)) {
    if (!candidateKind(parser.ast, node, pattern.patternKind)) continue;
    const captures: CaptureMap = {};
    const symbolReferences = new Map<string, ReferenceCapture<RawNode>[]>();
    if (
      matchNode({
        target: node,
        patternNode: patternRoot,
        pattern,
        file,
        adapter: parser.ast,
        parser,
        sourceIndex,
        parentMap,
        semanticModel,
        captures,
        symbolReferences,
        positionHint: "unknown",
      })
    ) {
      results.push({
        captures,
        symbols: createSymbolContext(symbolReferences),
      });
    }
  }
  return results;
}

interface MatchContext<RawNode> {
  target: RawNode;
  patternNode: RawNode;
  pattern: Pattern;
  file: SourceFile<RawNode>;
  adapter: AstAdapter<RawNode>;
  parser: ParserAdapter<RawNode>;
  sourceIndex: SourceIndex;
  parentMap: ParentMap<RawNode>;
  semanticModel: SemanticModel<RawNode>;
  captures: CaptureMap;
  symbolReferences: Map<string, ReferenceCapture<RawNode>[]>;
  positionHint: ReferencePositionHint;
}

function matchNode<RawNode>(context: MatchContext<RawNode>): boolean {
  const {
    adapter,
    target,
    patternNode,
    pattern,
    file,
    sourceIndex,
    semanticModel,
    captures,
    symbolReferences,
    positionHint,
  } = context;
  const marker = captureMarker(adapter, patternNode);

  if (marker !== undefined) {
    const part = pattern.compiled.parts[marker];
    if (part?.kind !== "capture") return false;
    const capturePart = part as Capture<string, unknown, CaptureMap>;
    if (capturePart.captureType === "object-like" && !adapter.isObjectExpression(target)) {
      return false;
    }
    if (capturePart.captureType === "reference") {
      const options = capturePart.referenceOptions;
      const expectedName = options === undefined ? capturePart.name : options.expectedName;
      const name = referenceName(target, adapter);
      if (
        !isReferenceLike(target, adapter, context.parentMap) ||
        (expectedName !== undefined && name !== expectedName) ||
        !matchesReferenceKind(target, positionHint, options?.kind, adapter)
      ) {
        return false;
      }
      const reference = semanticModel.reference(
        target,
        name ?? sourceText(target, sourceIndex, adapter),
      );
      captures[capturePart.name] = reference;
      addSymbolReference(symbolReferences, reference);
      return true;
    }

    if (capturePart.innerPattern !== undefined) {
      const innerRoot = compileInnerPattern(capturePart.innerPattern, context.parser, file.path);
      if (innerRoot === undefined) return false;
      if (
        !matchNode({
          ...context,
          target,
          patternNode: innerRoot,
          pattern: capturePart.innerPattern,
        })
      ) {
        return false;
      }
    }

    captures[capturePart.name] = new RuntimeExpressionCapture(target, file, {
      adapter,
      sourceIndex,
    });
    return true;
  }

  if (adapter.kind(target) !== adapter.kind(patternNode)) return false;

  if (adapter.isIdentifier(patternNode)) {
    const expected = adapter.identifierName(patternNode);
    const actual = adapter.identifierName(target);
    if (expected !== actual || expected === undefined) return false;
    addSymbolReference(symbolReferences, semanticModel.reference(target, expected));
    return true;
  }

  if (adapter.isLiteral(patternNode)) {
    return Object.is(adapter.literalValue(target), adapter.literalValue(patternNode));
  }

  if (adapter.shallowEqual?.(target, patternNode) === false) return false;

  const targetChildren = [...adapter.children(target)];
  const patternChildren = [...adapter.children(patternNode)];
  if (targetChildren.length !== patternChildren.length) return false;

  for (let index = 0; index < targetChildren.length; index += 1) {
    const targetChild = targetChildren[index];
    const patternChild = patternChildren[index];
    if (targetChild === undefined || patternChild === undefined) return false;
    if (
      !matchNode({
        ...context,
        target: targetChild,
        patternNode: patternChild,
        positionHint: referencePosition(target, targetChild, adapter),
      })
    ) {
      return false;
    }
  }
  return true;
}

function compileInnerPattern<RawNode>(
  pattern: Pattern,
  parser: ParserAdapter<RawNode>,
  sourcePath: string,
): RawNode | undefined {
  const parsed = parser.parse({
    path: `__comorph_inner__.${syntaxExtension(sourcePath)}`,
    source: patternParseSource(pattern),
    syntax: inferSyntax(sourcePath),
  });
  return findPatternRoot(parsed.file.ast, parser.ast, pattern);
}

function patternParseSource(pattern: Pattern): string {
  return pattern.patternKind === "objectExpr" || pattern.patternKind === "expr"
    ? `(${pattern.source})`
    : pattern.source;
}

function captureMarker<RawNode>(adapter: AstAdapter<RawNode>, node: RawNode): number | undefined {
  if (!adapter.isIdentifier(node)) return undefined;
  const name = adapter.identifierName(node);
  const match = /^__COMORPH_CAPTURE_(\d+)__$/.exec(name ?? "");
  if (match === null) return undefined;
  const index = Number(match[1]);
  return Number.isSafeInteger(index) ? index : undefined;
}

function findPatternRoot<RawNode>(
  program: RawNode,
  adapter: AstAdapter<RawNode>,
  pattern: Pattern,
): RawNode | undefined {
  return [...walk(program, adapter)].find((node) =>
    candidateKind(adapter, node, pattern.patternKind),
  );
}

function candidateKind<RawNode>(
  adapter: AstAdapter<RawNode>,
  node: RawNode,
  kind: Pattern["patternKind"],
): boolean {
  if (kind === "call") return adapter.isCallExpression(node);
  if (kind === "objectExpr") return adapter.isObjectExpression(node);
  if (kind === "stmt") {
    return adapter.kind(node).endsWith("Statement") || adapter.kind(node).endsWith("Declaration");
  }
  return (
    !adapter.isProgram(node) &&
    !adapter.kind(node).endsWith("Statement") &&
    !adapter.kind(node).endsWith("Declaration")
  );
}

function* walk<RawNode>(root: RawNode, adapter: AstAdapter<RawNode>): Iterable<RawNode> {
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) continue;
    yield node;
    const children = [...adapter.children(node)];
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (child !== undefined) stack.push(child);
    }
  }
}

function collectImports<RawNode>(
  file: SourceFile<RawNode>,
  adapter: AstAdapter<RawNode>,
): Map<string, CollectedImportBinding<RawNode>[]> {
  const result = new Map<string, CollectedImportBinding<RawNode>[]>();
  for (const node of walk(file.ast, adapter)) {
    if (!adapter.isImportDeclaration(node)) continue;
    const source = adapter.importSource(node);
    if (source === undefined) continue;
    for (const specifier of adapter.importSpecifiers(node)) {
      const local = adapter.importSpecifierLocalName?.(specifier);
      const kind = adapter.importSpecifierKind?.(specifier);
      if (local === undefined || kind === undefined) continue;
      const imported =
        kind === "default"
          ? "default"
          : kind === "namespace"
            ? "*"
            : adapter.importSpecifierImportedName?.(specifier);
      if (imported === undefined) continue;
      const bindings = result.get(local) ?? [];
      bindings.push({
        source,
        kind,
        imported,
        local,
        declaration: specifier,
      });
      result.set(local, bindings);
    }
  }
  return result;
}

interface ResolvedBinding<RawNode> {
  readonly key: object;
  readonly name: string;
  readonly kind: BindingKind;
  readonly declaration?: RawNode;
  readonly importBinding?: ImportBinding;
  readonly shadowed: boolean;
}

class SemanticModel<RawNode> {
  private readonly scopedBindings = new WeakMap<object, Map<string, ResolvedBinding<RawNode>>>();
  private readonly globalBindings = new Map<string, ResolvedBinding<RawNode>>();
  private readonly bindingObjects = new WeakMap<object, RuntimeBindingReference<RawNode>>();
  private readonly referenceCache = new WeakMap<object, RuntimeReferenceCapture<RawNode>>();

  constructor(
    private readonly file: SourceFile<RawNode>,
    private readonly adapter: AstAdapter<RawNode>,
    private readonly sourceIndex: SourceIndex,
    private readonly parentMap: ParentMap<RawNode>,
    private readonly imports: Map<string, CollectedImportBinding<RawNode>[]>,
  ) {}

  reference(node: RawNode, fallbackName: string): RuntimeReferenceCapture<RawNode> {
    if (isObject(node)) {
      const cached = this.referenceCache.get(node);
      if (cached !== undefined) return cached;
    }
    const name = referenceName(node, this.adapter) ?? fallbackName;
    const resolved = this.resolve(node, name);
    const binding = this.bindingObject(resolved);
    const reference = new RuntimeReferenceCapture(
      node,
      this.file,
      { adapter: this.adapter, sourceIndex: this.sourceIndex },
      name,
      binding,
      resolved.shadowed,
    );
    if (isObject(node)) this.referenceCache.set(node, reference);
    return reference;
  }

  resolve(node: RawNode, name: string): ResolvedBinding<RawNode> {
    let ancestor = this.parentMap.parentOf(node);
    while (ancestor !== undefined) {
      if (this.adapter.isProgram(ancestor)) {
        const imported = this.imports.get(name)?.[0];
        if (imported !== undefined) {
          return this.scopedBinding(ancestor, name, {
            kind: "import",
            importBinding: imported,
            declaration: imported.declaration,
            shadowed: false,
          });
        }
      }
      if (this.adapter.scopeBindings?.(ancestor)?.includes(name)) {
        const detail = this.adapter.scopeBinding?.(ancestor, name);
        return this.scopedBinding(ancestor, name, {
          kind: detail?.kind ?? "unknown",
          ...(detail === undefined ? {} : { declaration: detail.declaration }),
          shadowed: this.hasOuterBinding(ancestor, name),
        });
      }
      ancestor = this.parentMap.parentOf(ancestor);
    }

    const existing = this.globalBindings.get(name);
    if (existing !== undefined) return existing;
    const global: ResolvedBinding<RawNode> = {
      key: {},
      name,
      kind: "global",
      shadowed: false,
    };
    this.globalBindings.set(name, global);
    return global;
  }

  references(binding: ResolvedBinding<RawNode>): readonly ReferenceCapture<RawNode>[] {
    const references: ReferenceCapture<RawNode>[] = [];
    for (const node of walk(this.file.ast, this.adapter)) {
      if (!this.adapter.isIdentifier(node)) continue;
      const name = this.adapter.identifierName(node);
      if (name !== binding.name || node === binding.declaration) continue;
      if (this.insideImportDeclaration(node)) continue;
      if (!isReferenceLike(node, this.adapter, this.parentMap)) continue;
      const resolved = this.resolve(node, name);
      if (resolved.key === binding.key) {
        references.push(this.reference(node, name));
      }
    }
    return references;
  }

  private bindingObject(binding: ResolvedBinding<RawNode>): RuntimeBindingReference<RawNode> {
    const cached = this.bindingObjects.get(binding.key);
    if (cached !== undefined) return cached;
    const result = new RuntimeBindingReference(this, binding);
    this.bindingObjects.set(binding.key, result);
    return result;
  }

  private scopedBinding(
    scope: RawNode,
    name: string,
    data: Omit<ResolvedBinding<RawNode>, "key" | "name">,
  ): ResolvedBinding<RawNode> {
    if (!isObject(scope)) {
      return { key: {}, name, ...data };
    }
    let bindings = this.scopedBindings.get(scope);
    if (bindings === undefined) {
      bindings = new Map();
      this.scopedBindings.set(scope, bindings);
    }
    const existing = bindings.get(name);
    if (existing !== undefined) return existing;
    const binding = { key: {}, name, ...data };
    bindings.set(name, binding);
    return binding;
  }

  private hasOuterBinding(scope: RawNode, name: string): boolean {
    let ancestor = this.parentMap.parentOf(scope);
    while (ancestor !== undefined) {
      if (
        this.adapter.scopeBindings?.(ancestor)?.includes(name) ||
        (this.adapter.isProgram(ancestor) && this.imports.has(name))
      ) {
        return true;
      }
      ancestor = this.parentMap.parentOf(ancestor);
    }
    return false;
  }

  private insideImportDeclaration(node: RawNode): boolean {
    let ancestor = this.parentMap.parentOf(node);
    while (ancestor !== undefined) {
      if (this.adapter.isImportDeclaration(ancestor)) return true;
      if (this.adapter.isProgram(ancestor)) return false;
      ancestor = this.parentMap.parentOf(ancestor);
    }
    return false;
  }
}

class RuntimeBindingReference<RawNode> implements BindingReference<RawNode> {
  constructor(
    private readonly model: SemanticModel<RawNode>,
    private readonly resolved: ResolvedBinding<RawNode>,
  ) {}

  name(): string {
    return this.resolved.name;
  }

  kind(): BindingKind {
    return this.resolved.kind;
  }

  declaration(): NodeCapture<RawNode> | undefined {
    const node = this.resolved.declaration;
    return node === undefined ? undefined : this.model.reference(node, this.resolved.name);
  }

  references(): readonly ReferenceCapture<RawNode>[] {
    return this.model.references(this.resolved);
  }

  isImport(): boolean {
    return this.resolved.kind === "import";
  }

  importBinding(): ImportBinding | undefined {
    return this.resolved.importBinding;
  }

  isShadowedAt(node: NodeCapture<RawNode>): boolean {
    return this.model.resolve(node.raw(), this.resolved.name).key !== this.resolved.key;
  }
}

function createSymbolContext<RawNode>(
  references: Map<string, ReferenceCapture<RawNode>[]>,
): SymbolContext<RawNode> {
  return {
    reference(name) {
      return references.get(name)?.[0];
    },
    references(name) {
      return references.get(name) ?? [];
    },
  };
}

function addSymbolReference<RawNode>(
  references: Map<string, ReferenceCapture<RawNode>[]>,
  reference: ReferenceCapture<RawNode>,
): void {
  const items = references.get(reference.name()) ?? [];
  if (!items.includes(reference)) items.push(reference);
  references.set(reference.name(), items);
}

function isReferenceLike<RawNode>(
  node: RawNode,
  adapter: AstAdapter<RawNode>,
  parentMap: ParentMap<RawNode>,
): boolean {
  if (adapter.isMemberExpression(node)) return true;
  if (!adapter.isIdentifier(node)) return false;

  const parent = parentMap.parentOf(node);
  if (parent !== undefined) {
    if (
      adapter.isMemberExpression(parent) &&
      adapter.memberProperty(parent) === node &&
      !adapter.memberComputed(parent)
    ) {
      return false;
    }
    if (
      adapter.isProperty(parent) &&
      adapter.propertyKey(parent) === node &&
      !adapter.propertyComputed(parent) &&
      !adapter.propertyShorthand(parent)
    ) {
      return false;
    }
  }

  const name = adapter.identifierName(node);
  if (name === undefined) return false;
  let scope = parent;
  while (scope !== undefined) {
    if (adapter.scopeBinding?.(scope, name)?.declaration === node) {
      return false;
    }
    scope = parentMap.parentOf(scope);
  }
  return true;
}

function matchesReferenceKind<RawNode>(
  node: RawNode,
  position: ReferencePositionHint,
  expected: ReferenceKind | readonly ReferenceKind[] | undefined,
  adapter: AstAdapter<RawNode>,
): boolean {
  if (expected === undefined) return true;
  const kinds = Array.isArray(expected) ? expected : [expected];
  return kinds.some((kind) => {
    if (kind === "identifier") return adapter.isIdentifier(node);
    if (kind === "member") return adapter.isMemberExpression(node);
    if (kind === "call-callee" || kind === "import-specifier" || kind === "export-specifier") {
      return kind === position && adapter.isIdentifier(node);
    }
    return kind === position;
  });
}

function referencePosition<RawNode>(
  parent: RawNode,
  child: RawNode,
  adapter: AstAdapter<RawNode>,
): ReferencePositionHint {
  const parentKind = adapter.kind(parent);
  if (
    parentKind === "ImportSpecifier" ||
    parentKind === "ImportDefaultSpecifier" ||
    parentKind === "ImportNamespaceSpecifier"
  ) {
    return "import-specifier";
  }
  if (parentKind === "ExportSpecifier") return "export-specifier";
  if (adapter.isCallExpression(parent)) {
    if (adapter.callCallee(parent) === child) return "call-callee";
    if (adapter.callArguments(parent).includes(child)) return "call-argument";
  }
  if (adapter.isMemberExpression(parent)) {
    if (adapter.memberObject(parent) === child) return "member-object";
    if (adapter.memberProperty(parent) === child) return "member-property";
  }
  return "standalone-expression";
}

function referenceName<RawNode>(node: RawNode, adapter: AstAdapter<RawNode>): string | undefined {
  return adapter.identifierName(node);
}

function sourceText<RawNode>(
  node: RawNode,
  sourceIndex: SourceIndex,
  adapter: AstAdapter<RawNode>,
): string {
  const span = adapter.span(node);
  if (span === undefined) return "";
  try {
    return sourceIndex.text(sourceIndex.toPatchRange(span));
  } catch {
    return "";
  }
}

function isObject(value: unknown): value is object {
  return (typeof value === "object" && value !== null) || typeof value === "function";
}

function inferSyntax(path: string): "js" | "jsx" | "ts" | "tsx" {
  if (path.endsWith(".tsx")) return "tsx";
  if (path.endsWith(".ts") || path.endsWith(".mts") || path.endsWith(".cts")) {
    return "ts";
  }
  if (path.endsWith(".jsx")) return "jsx";
  return "js";
}

function syntaxExtension(path: string): string {
  return inferSyntax(path);
}
