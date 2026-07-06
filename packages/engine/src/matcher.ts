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
import {
  RuntimeExpressionCapture,
  RuntimeNodeCapture,
  RuntimeNodeListCapture,
  RuntimeOptionalCapture,
  RuntimeObjectPropertyCapture,
  RuntimeReferenceCapture,
} from "./capture.js";
import type { ParserAdapter } from "./runtime-context.js";

export interface MatchResult {
  captures: CaptureMap;
  symbols: SymbolContext;
  target: NodeCapture<any>;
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
      if (pattern.patternKind === "objectProperty") {
        captures.property = new RuntimeObjectPropertyCapture(node, file, {
          adapter: parser.ast,
          sourceIndex,
          parentMap,
        });
      }
      results.push({
        captures,
        symbols: createSymbolContext(symbolReferences),
        target: new RuntimeNodeCapture(node, file, {
          adapter: parser.ast,
          sourceIndex,
          parentMap,
        }),
      });
    }
  }
  return results;
}

export function findNodeMatches<RawNode>(
  file: SourceFile<RawNode>,
  parser: ParserAdapter<RawNode>,
  selector: { kind: string },
): MatchResult[] {
  const sourceIndex = createSourceIndex(file.source);
  const parentMap = createParentMap(file.ast, parser.ast);
  const runtime = { adapter: parser.ast, sourceIndex, parentMap };
  const symbols = createSymbolContext(new Map());
  const results: MatchResult[] = [];

  for (const node of walk(file.ast, parser.ast)) {
    if (parser.ast.kind(node) !== selector.kind) continue;
    results.push({
      captures: {
        node: new RuntimeNodeCapture(node, file, runtime),
      },
      symbols,
      target: new RuntimeNodeCapture(node, file, runtime),
    });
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
  if (
    pattern.patternKind === "jsxElement" &&
    adapter.kind(target) === "JSXElement" &&
    adapter.kind(patternNode) === "JSXElement"
  ) {
    const targetOpening = [...adapter.children(target)].find(
      (node) => adapter.kind(node) === "JSXOpeningElement",
    );
    const patternOpening = [...adapter.children(patternNode)].find(
      (node) => adapter.kind(node) === "JSXOpeningElement",
    );
    return (
      targetOpening !== undefined &&
      patternOpening !== undefined &&
      matchNode({ ...context, target: targetOpening, patternNode: patternOpening })
    );
  }
  const wrappedCapture = wrappedScalarCapture(context, patternNode);
  if (wrappedCapture !== undefined) {
    if (
      wrappedCapture.captureType === "statement" &&
      !(adapter.kind(target).endsWith("Statement") || adapter.kind(target).endsWith("Declaration"))
    ) {
      return false;
    }
    if (
      wrappedCapture.captureType === "declaration" &&
      !adapter.kind(target).endsWith("Declaration")
    ) {
      return false;
    }
    captures[wrappedCapture.name] = new RuntimeExpressionCapture(target, file, {
      adapter,
      sourceIndex,
      parentMap: context.parentMap,
    });
    return true;
  }
  const marker = captureMarker(adapter, patternNode);

  if (marker !== undefined) {
    const part = pattern.compiled.parts[marker];
    if (part?.kind !== "capture") return false;
    const capturePart = part as Capture<string, unknown, CaptureMap>;
    if (!matchesCaptureType(target, capturePart.captureType, adapter)) {
      return false;
    }
    if (capturePart.captureType === "identifier") {
      const name = adapter.identifierName(target);
      if (name === undefined) return false;
      const reference = semanticModel.reference(target, name);
      captures[capturePart.name] = reference;
      addSymbolReference(symbolReferences, reference);
      return true;
    }
    if (capturePart.captureType === "reference") {
      const options = capturePart.referenceOptions;
      const expectedName = options === undefined ? capturePart.name : options.expectedName;
      const name = referenceName(target, adapter) ?? sourceText(target, sourceIndex, adapter);
      if (
        (!isReferenceLike(target, adapter, context.parentMap) &&
          !allowsReferencePosition(options?.kind, positionHint)) ||
        (expectedName !== undefined && name !== expectedName) ||
        !matchesReferenceKind(target, positionHint, options?.kind, adapter)
      ) {
        return false;
      }
      const reference = semanticModel.reference(target, name);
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
      parentMap: context.parentMap,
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
    const actual = adapter.literalValue(target);
    const expected = adapter.literalValue(patternNode);
    return actual === undefined && expected === undefined
      ? adapter.shallowEqual?.(target, patternNode) !== false
      : Object.is(actual, expected);
  }

  if (
    !(
      pattern.patternKind === "jsxElement" &&
      adapter.kind(target) === "JSXOpeningElement" &&
      adapter.kind(patternNode) === "JSXOpeningElement"
    ) &&
    adapter.shallowEqual?.(target, patternNode) === false
  ) {
    return false;
  }

  const targetChildren = [...adapter.children(target)];
  const patternChildren = [...adapter.children(patternNode)];
  return matchChildSequence(context, target, targetChildren, patternChildren, 0, 0);
}

function allowsReferencePosition(
  expected: ReferenceKind | readonly ReferenceKind[] | undefined,
  position: ReferencePositionHint,
): boolean {
  const kinds = expected === undefined ? [] : Array.isArray(expected) ? expected : [expected];
  return kinds.includes(position as ReferenceKind);
}

function wrappedScalarCapture<RawNode>(
  context: MatchContext<RawNode>,
  patternNode: RawNode,
): Capture<string, unknown, CaptureMap> | undefined {
  const nodeKind = context.adapter.kind(patternNode);
  const supportsWrapper =
    (context.pattern.patternKind === "stmt" && nodeKind === "ExpressionStatement") ||
    (context.pattern.patternKind === "decl" && nodeKind === "VariableDeclaration");
  if (!supportsWrapper) return undefined;
  const indices: number[] = [];
  for (const node of walk(patternNode, context.adapter)) {
    const index = captureMarker(context.adapter, node);
    if (index !== undefined) indices.push(index);
  }
  const unique = [...new Set(indices)];
  if (unique.length !== 1) return undefined;
  const part = context.pattern.compiled.parts[unique[0] ?? -1];
  if (part?.kind !== "capture") return undefined;
  const capturePart = part as Capture<string, unknown, CaptureMap>;
  if (
    capturePart.captureType !== "statement" &&
    capturePart.captureType !== "declaration" &&
    capturePart.captureType !== "node"
  ) {
    return undefined;
  }
  return capturePart;
}

function matchChildSequence<RawNode>(
  context: MatchContext<RawNode>,
  targetParent: RawNode,
  targetChildren: readonly RawNode[],
  patternChildren: readonly RawNode[],
  targetIndex: number,
  patternIndex: number,
): boolean {
  if (patternIndex === patternChildren.length) {
    return targetIndex === targetChildren.length;
  }

  const patternChild = patternChildren[patternIndex];
  if (patternChild === undefined) return false;
  const capturePart = wrappedListCapture(context, patternChild);

  if (capturePart !== undefined) {
    const remainingPattern = patternChildren.length - patternIndex - 1;
    const maxLength = targetChildren.length - targetIndex - remainingPattern;
    if (maxLength < 0) return false;
    const lengths =
      capturePart.captureType === "optional"
        ? [1, 0].filter((length) => length <= maxLength)
        : Array.from({ length: maxLength + 1 }, (_, index) => maxLength - index);

    for (const length of lengths) {
      const segment = targetChildren.slice(targetIndex, targetIndex + length);
      if (!matchesListCaptureItems(segment, capturePart, context.adapter)) {
        continue;
      }
      const captureSnapshot = { ...context.captures };
      if (capturePart.captureType === "optional") {
        const node = segment[0];
        context.captures[capturePart.name] = new RuntimeOptionalCapture(
          node === undefined
            ? undefined
            : new RuntimeExpressionCapture(node, context.file, {
                adapter: context.adapter,
                sourceIndex: context.sourceIndex,
                parentMap: context.parentMap,
              }),
        );
      } else {
        context.captures[capturePart.name] = new RuntimeNodeListCapture(
          segment,
          context.file,
          targetParent,
          {
            adapter: context.adapter,
            sourceIndex: context.sourceIndex,
            parentMap: context.parentMap,
          },
        );
      }
      if (
        matchChildSequence(
          context,
          targetParent,
          targetChildren,
          patternChildren,
          targetIndex + length,
          patternIndex + 1,
        )
      ) {
        return true;
      }
      restoreCaptures(context.captures, captureSnapshot);
    }
    return false;
  }

  const targetChild = targetChildren[targetIndex];
  if (targetChild === undefined) return false;
  if (
    !matchNode({
      ...context,
      target: targetChild,
      patternNode: patternChild,
      positionHint: referencePosition(targetParent, targetChild, context.adapter),
    })
  ) {
    return false;
  }
  return matchChildSequence(
    context,
    targetParent,
    targetChildren,
    patternChildren,
    targetIndex + 1,
    patternIndex + 1,
  );
}

function wrappedListCapture<RawNode>(
  context: MatchContext<RawNode>,
  patternNode: RawNode,
): Capture<string, unknown, CaptureMap> | undefined {
  const indices: number[] = [];
  for (const node of walk(patternNode, context.adapter)) {
    const index = captureMarker(context.adapter, node);
    if (index !== undefined) indices.push(index);
  }
  const unique = [...new Set(indices)];
  if (unique.length !== 1) return undefined;
  const part = context.pattern.compiled.parts[unique[0] ?? -1];
  if (part?.kind !== "capture") return undefined;
  const capturePart = part as Capture<string, unknown, CaptureMap>;
  return LIST_CAPTURE_TYPES.has(capturePart.captureType) &&
    isListCaptureWrapper(
      context.adapter.kind(patternNode),
      captureMarker(context.adapter, patternNode) !== undefined,
      capturePart.captureType,
    )
    ? capturePart
    : undefined;
}

function isListCaptureWrapper(
  nodeKind: string,
  directMarker: boolean,
  captureType: Capture<string, unknown>["captureType"],
): boolean {
  if (directMarker) return true;
  if (captureType === "many" || captureType === "optional") return true;
  if (captureType === "body") return nodeKind === "ExpressionStatement";
  if (captureType === "props") return nodeKind === "JSXAttribute";
  if (captureType === "imports") return nodeKind === "ImportSpecifier";
  if (captureType === "exports") return nodeKind === "ExportSpecifier";
  return false;
}

function matchesListCaptureItems<RawNode>(
  nodes: readonly RawNode[],
  capturePart: Capture<string, unknown, CaptureMap>,
  adapter: AstAdapter<RawNode>,
): boolean {
  if (capturePart.captureType === "optional" && nodes.length > 1) return false;
  const inner = capturePart.innerCapture;
  if (inner === undefined) return true;
  return nodes.every((node) => matchesCaptureType(node, inner.captureType, adapter));
}

function restoreCaptures(captures: CaptureMap, snapshot: CaptureMap): void {
  for (const key of Object.keys(captures)) delete captures[key];
  Object.assign(captures, snapshot);
}

const LIST_CAPTURE_TYPES = new Set([
  "params",
  "args",
  "body",
  "props",
  "imports",
  "exports",
  "optional",
  "many",
]);

function matchesCaptureType<RawNode>(
  node: RawNode,
  type: Capture<string, unknown>["captureType"],
  adapter: AstAdapter<RawNode>,
): boolean {
  const kind = adapter.kind(node);
  if (type === "node" || type === "optional" || type === "many") return true;
  if (type === "object-like") return adapter.isObjectExpression(node);
  if (type === "identifier") return adapter.isIdentifier(node);
  if (type === "literal") return adapter.isLiteral(node);
  if (type === "statement") {
    return kind.endsWith("Statement") || kind.endsWith("Declaration");
  }
  if (type === "declaration") return kind.endsWith("Declaration");
  if (type === "expression" || type === "reference") {
    return !adapter.isProgram(node) && !kind.endsWith("Statement") && !kind.endsWith("Declaration");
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
  if (pattern.patternKind === "decl" && /^__COMORPH_CAPTURE_\d+__$/.test(pattern.source.trim())) {
    return `const ${pattern.source.trim()} = 0;`;
  }
  return pattern.patternKind === "objectExpr" ||
    pattern.patternKind === "objectProperty" ||
    pattern.patternKind === "arrayExpr" ||
    pattern.patternKind === "expr"
    ? pattern.patternKind === "objectProperty"
      ? `({ ${pattern.source} })`
      : `(${pattern.source})`
    : pattern.source;
}

function captureMarker<RawNode>(adapter: AstAdapter<RawNode>, node: RawNode): number | undefined {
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
  if (kind === "objectProperty") return adapter.isProperty(node);
  if (kind === "arrayExpr") return adapter.kind(node) === "ArrayExpression";
  if (kind === "jsx" || kind === "jsxElement") {
    return adapter.kind(node) === "JSXElement" || adapter.kind(node) === "JSXFragment";
  }
  if (kind === "importDecl") return adapter.kind(node) === "ImportDeclaration";
  if (kind === "exportDecl") return adapter.kind(node).startsWith("Export");
  if (kind === "decl") return adapter.kind(node).endsWith("Declaration");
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
    if (adapter.importDeclarationKind?.(node) === "type") continue;
    const source = adapter.importSource(node);
    if (source === undefined) continue;
    for (const specifier of adapter.importSpecifiers(node)) {
      if (adapter.importSpecifierIsTypeOnly?.(specifier) === true) continue;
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
    const bindingNode = memberBindingNode(node, this.adapter);
    const bindingName = referenceName(bindingNode, this.adapter) ?? name;
    const resolved = this.resolve(bindingNode, bindingName);
    const binding = this.bindingObject(resolved);
    const reference = new RuntimeReferenceCapture(
      node,
      this.file,
      {
        adapter: this.adapter,
        sourceIndex: this.sourceIndex,
        parentMap: this.parentMap,
      },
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
  if (!isIdentifierLike(node, adapter)) return false;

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
    if (kind === "identifier") return isIdentifierLike(node, adapter);
    if (kind === "member") return adapter.isMemberExpression(node);
    if (kind === "call-callee") {
      return kind === position && (adapter.isIdentifier(node) || adapter.isMemberExpression(node));
    }
    if (kind === "import-specifier" || kind === "export-specifier") {
      return kind === position && adapter.isIdentifier(node);
    }
    return kind === position;
  });
}

function isIdentifierLike<RawNode>(node: RawNode, adapter: AstAdapter<RawNode>): boolean {
  return adapter.isIdentifier(node) || adapter.kind(node) === "JSXIdentifier";
}

function memberBindingNode<RawNode>(node: RawNode, adapter: AstAdapter<RawNode>): RawNode {
  let current = node;
  while (adapter.isMemberExpression(current)) {
    const object = adapter.memberObject(current);
    if (object === undefined) break;
    current = object;
  }
  return current;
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
