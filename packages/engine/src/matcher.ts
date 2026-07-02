import {
  createParentMap,
  createSourceIndex,
  type AstAdapter,
  type ParentMap,
  type SourceIndex
} from "@comorph/ast";
import type {
  Capture,
  CaptureMap,
  Pattern,
  SourceFile
} from "@comorph/types";
import { RuntimeExpressionCapture } from "./capture.js";
import type { ParserAdapter } from "./runtime-context.js";

export interface MatchResult {
  captures: CaptureMap;
  symbols: Record<string, SemanticReference>;
}

export type ImportBindingKind = "default" | "named" | "namespace";

export interface ImportBinding {
  source: string;
  kind: ImportBindingKind;
  imported: string | "default" | "*";
  local: string;
}

export class SemanticReference {
  constructor(
    readonly name: string,
    private readonly bindings: readonly ImportBinding[],
  ) {}

  importedFrom(source: string, imported?: string): boolean {
    return this.bindings.some((binding) => {
      if (binding.source !== source) return false;
      return imported === undefined || binding.imported === imported;
    });
  }

  importedAsDefaultFrom(source: string): boolean {
    return this.bindings.some((binding) => {
      return binding.source === source && binding.kind === "default";
    });
  }

  importedAsNamespaceFrom(source: string): boolean {
    return this.bindings.some((binding) => {
      return binding.source === source && binding.kind === "namespace";
    });
  }
}

export function findMatches<RawNode>(
  file: SourceFile<RawNode>,
  parser: ParserAdapter<RawNode>,
  pattern: Pattern,
): MatchResult[] {
  const patternFile = parser.parse({
    path: `__comorph_pattern__.${syntaxExtension(file.path)}`,
    source: patternParseSource(pattern),
    syntax: inferSyntax(file.path)
  }).file;
  const patternRoot = findPatternRoot(patternFile.ast, parser.ast, pattern);
  if (patternRoot === undefined) {
    throw new TypeError(`Pattern could not be compiled: ${pattern.source}`);
  }

  const sourceIndex = createSourceIndex(file.source);
  const imports = collectImports(file, parser.ast);
  const parentMap = createParentMap(file.ast, parser.ast);
  const results: MatchResult[] = [];

  for (const node of walk(file.ast, parser.ast)) {
    if (!candidateKind(parser.ast, node, pattern.patternKind)) continue;
    const captures: CaptureMap = {};
    const symbols: Record<string, SemanticReference> = {};
    if (
      matchNode({
        target: node,
        patternNode: patternRoot,
        pattern,
        file,
        adapter: parser.ast,
        parser,
        sourceIndex,
        imports,
        parentMap,
        captures,
        symbols
      })
    ) {
      results.push({ captures, symbols });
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
  imports: Map<string, ImportBinding[]>;
  parentMap: ParentMap<RawNode>;
  captures: CaptureMap;
  symbols: Record<string, SemanticReference>;
}

function matchNode<RawNode>(context: MatchContext<RawNode>): boolean {
  const {
    adapter,
    target,
    patternNode,
    pattern,
    file,
    sourceIndex,
    imports,
    parentMap,
    captures,
    symbols
  } = context;
  const marker = captureMarker(adapter, patternNode);

  if (marker !== undefined) {
    const part = pattern.compiled.parts[marker];
    if (part?.kind !== "capture") return false;
    const capturePart = part as Capture<string, unknown, CaptureMap>;
    if (
      capturePart.captureType === "object-like" &&
      !adapter.isObjectExpression(target)
    ) {
      return false;
    }

    if (capturePart.innerPattern !== undefined) {
      const innerRoot = compileInnerPattern(
        capturePart.innerPattern,
        context.parser,
        file.path,
      );
      if (innerRoot === undefined) return false;
      if (
        !matchNode({
          ...context,
          target,
          patternNode: innerRoot,
          pattern: capturePart.innerPattern
        })
      ) {
        return false;
      }
    }

    captures[capturePart.name] = new RuntimeExpressionCapture(
      target,
      file,
      { adapter, sourceIndex },
    );
    return true;
  }

  if (adapter.kind(target) !== adapter.kind(patternNode)) return false;

  if (adapter.isIdentifier(patternNode)) {
    const expected = adapter.identifierName(patternNode);
    const actual = adapter.identifierName(target);
    if (expected !== actual || expected === undefined) return false;
    symbols[expected] = new SemanticReference(
      expected,
      isShadowed(target, expected, adapter, parentMap)
        ? []
        : imports.get(expected) ?? [],
    );
    return true;
  }

  if (adapter.isLiteral(patternNode)) {
    return Object.is(
      adapter.literalValue(target),
      adapter.literalValue(patternNode),
    );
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
        patternNode: patternChild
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
    syntax: inferSyntax(sourcePath)
  });
  return findPatternRoot(parsed.file.ast, parser.ast, pattern);
}

function patternParseSource(pattern: Pattern): string {
  return pattern.patternKind === "objectExpr" || pattern.patternKind === "expr"
    ? `(${pattern.source})`
    : pattern.source;
}

function captureMarker<RawNode>(
  adapter: AstAdapter<RawNode>,
  node: RawNode,
): number | undefined {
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
  if (kind === "stmt") return adapter.kind(node).endsWith("Statement");
  return (
    !adapter.isProgram(node) &&
    !adapter.kind(node).endsWith("Statement") &&
    !adapter.kind(node).endsWith("Declaration")
  );
}

function* walk<RawNode>(
  root: RawNode,
  adapter: AstAdapter<RawNode>,
): Iterable<RawNode> {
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
): Map<string, ImportBinding[]> {
  const result = new Map<string, ImportBinding[]>();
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
      bindings.push({ source, kind, imported, local });
      result.set(local, bindings);
    }
  }
  return result;
}

function isShadowed<RawNode>(
  node: RawNode,
  name: string,
  adapter: AstAdapter<RawNode>,
  parentMap: ParentMap<RawNode>,
): boolean {
  let ancestor = parentMap.parentOf(node);

  while (ancestor !== undefined) {
    if (adapter.isProgram(ancestor)) return false;
    const bindings = adapter.scopeBindings?.(ancestor);
    if (bindings?.includes(name)) return true;
    ancestor = parentMap.parentOf(ancestor);
  }

  return false;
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
