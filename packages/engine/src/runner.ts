import { createSourceIndex, type AstAdapter, type SourceIndex } from "@comorph/ast";
import {
  createCodemodContext,
  TransformRegistry,
  type CodemodModule,
  type FileEditApi,
} from "@comorph/core";
import {
  EditSession,
  FailEditSignal,
  isEditSignal,
  ReviewEditSignal,
  signalToDiagnostic,
  SkipEditSignal,
  withEditSession,
} from "@comorph/edit";
import { applyPatches, planPatches, validatePatches, type SourcePatch } from "@comorph/patch";
import type {
  CaptureMap,
  Diagnostic,
  DiagnosticInput,
  NodeCapture,
  NodeInput,
  SourceFile,
} from "@comorph/types";
import { findMatches, findNodeMatches } from "./matcher.js";
import type { ParserAdapter } from "./runtime-context.js";

export interface RunTransformOptions<RawNode = unknown> {
  transform: CodemodModule;
  files: readonly {
    path: string;
    source: string;
  }[];
  parser: ParserAdapter<RawNode>;
}

export interface RunTransformResult {
  files: readonly RunFileResult[];
  diagnostics: readonly Diagnostic[];
}

export interface RunFileResult {
  path: string;
  source: string;
  output: string;
  changed: boolean;
  matches: number;
}

export async function runTransform<RawNode>(
  options: RunTransformOptions<RawNode>,
): Promise<RunTransformResult> {
  const registry = new TransformRegistry();
  try {
    options.transform.setup(createCodemodContext(registry));
  } catch (error) {
    return {
      files: options.files.map((file) => ({
        ...file,
        output: file.source,
        changed: false,
        matches: 0,
      })),
      diagnostics: [internalError(error)],
    };
  }
  const fileResults: RunFileResult[] = [];
  const diagnostics: Diagnostic[] = [];

  for (const input of options.files) {
    let matchCount = 0;
    let parsed;
    try {
      parsed = options.parser.parse({
        path: input.path,
        source: input.source,
        syntax: inferSyntax(input.path),
      });
    } catch (error) {
      diagnostics.push(internalError(error, input.path));
      fileResults.push({
        path: input.path,
        source: input.source,
        output: input.source,
        changed: false,
        matches: 0,
      });
      continue;
    }
    diagnostics.push(...parsed.diagnostics);
    if (parsed.diagnostics.some((item) => item.severity === "failed")) {
      fileResults.push({
        path: input.path,
        source: input.source,
        output: input.source,
        changed: false,
        matches: 0,
      });
      continue;
    }

    const sourceIndex = createSourceIndex(input.source);
    const patches: SourcePatch[] = [];

    for (const registered of registry.transforms) {
      if (!registered.acceptsPath(input.path)) continue;
      const matches =
        registered.pattern !== undefined
          ? findMatches(parsed.file, options.parser, registered.pattern)
          : registered.selector !== undefined
            ? findNodeMatches(parsed.file, options.parser, registered.selector)
            : [];
      matchCount += matches.length;

      for (const match of matches) {
        const whereContext = {
          symbols: match.symbols,
          ...match.captures,
        };
        let passes = false;
        try {
          passes = true;
          for (const predicate of registered.predicates) {
            const result = predicate(whereContext);
            if (typeof result === "boolean") {
              if (!result) {
                passes = false;
                break;
              }
              continue;
            }
            if (result.kind === "pass") continue;
            passes = false;
            if (result.reason !== undefined) {
              diagnostics.push(
                withFile(
                  {
                    ...result.reason,
                    severity: result.kind === "review" ? "review" : "skipped",
                    confidence:
                      result.reason.confidence ??
                      (result.kind === "review" ? "needs-review" : "safe"),
                  },
                  input.path,
                ),
              );
            }
            break;
          }
        } catch (error) {
          diagnostics.push(internalError(error, input.path));
          continue;
        }
        if (!passes) {
          continue;
        }

        const session = new EditSession({
          file: parsed.file,
          adapter: options.parser.ast,
          sourceIndex,
        });
        try {
          withEditSession(session, () => {
            registered.transform(
              createEditContext({
                captures: match.captures,
                target: match.target,
                registry,
                file: input.path,
                session,
                sourceFile: parsed.file,
                adapter: options.parser.ast,
                sourceIndex,
              }),
            );
          });
        } catch (error) {
          session.rollback();
          if (isEditSignal(error)) {
            diagnostics.push(withFile(signalToDiagnostic(error), input.path));
          } else {
            diagnostics.push(internalError(error, input.path));
          }
          continue;
        }

        let plan;
        try {
          plan = planPatches(
            {
              sourceFile: parsed.file,
              adapter: options.parser.ast,
              sourceIndex,
            },
            session.commit(),
          );
        } catch (error) {
          diagnostics.push(internalError(error, input.path));
          continue;
        }
        diagnostics.push(...plan.diagnostics);
        patches.push(...plan.patches);
      }
    }

    let output = input.source;
    const validation = validatePatches(input.path, input.source.length, patches);
    diagnostics.push(...validation.diagnostics);
    if (validation.ok) {
      try {
        output = applyPatches(input.source, patches);
      } catch (error) {
        diagnostics.push(internalError(error, input.path));
      }
    }

    fileResults.push({
      path: input.path,
      source: input.source,
      output,
      changed: output !== input.source,
      matches: matchCount,
    });
  }

  return {
    files: fileResults,
    diagnostics: [...registry.diagnostics, ...diagnostics],
  };
}

function createEditContext<RawNode>(context: {
  captures: CaptureMap;
  target: import("@comorph/types").NodeCapture;
  registry: TransformRegistry;
  file: string;
  session: EditSession;
  sourceFile: SourceFile<RawNode>;
  adapter: AstAdapter<RawNode>;
  sourceIndex: SourceIndex;
}): CaptureMap {
  return {
    ...context.captures,
    file: createFileEditApi(context),
    target: context.target,
    skip(reason: unknown): never {
      throw new SkipEditSignal(toDiagnostic("skipped", reason, context.file));
    },
    review(reason: unknown): never {
      throw new ReviewEditSignal(toDiagnostic("review", reason, context.file));
    },
    fail(reason: unknown): never {
      throw new FailEditSignal(toDiagnostic("failed", reason, context.file));
    },
    diagnostic(diagnostic: DiagnosticInput): void {
      context.registry.addDiagnostic(
        withFile(
          {
            severity: diagnostic.severity ?? "review",
            confidence: diagnostic.confidence ?? "needs-review",
            ...diagnostic,
          },
          context.file,
        ),
      );
    },
  };
}

function createFileEditApi<RawNode>(context: {
  session: EditSession;
  sourceFile: SourceFile<RawNode>;
  adapter: AstAdapter<RawNode>;
  sourceIndex: SourceIndex;
}): FileEditApi {
  return {
    insertAfterImports(value) {
      const offset = insertionOffset(context);
      const source = nodeInputSource(value);
      const replacement = offset === 0 ? `${source}\n` : `\n${source}`;
      const existing = context.session.commands.find(
        (command) =>
          command.kind === "source.replace" &&
          command.range.start === offset &&
          command.range.end === offset,
      );
      if (existing?.kind === "source.replace") {
        existing.replacement += replacement;
      } else {
        context.session.addCommand({
          kind: "source.replace",
          range: { start: offset, end: offset },
          replacement,
        });
      }
    },

    pickLocalName(preferred, options = {}) {
      const reserved = topLevelBindings(context);
      for (const candidate of [preferred, ...(options.fallbacks ?? [])]) {
        assertIdentifier(candidate);
        if (!reserved.has(candidate)) return candidate;
      }
      let suffix = 2;
      while (reserved.has(`${preferred}${suffix}`)) suffix += 1;
      return `${preferred}${suffix}`;
    },
  };
}

function insertionOffset<RawNode>(context: {
  sourceFile: SourceFile<RawNode>;
  adapter: AstAdapter<RawNode>;
  sourceIndex: SourceIndex;
}): number {
  const statements = [...context.adapter.children(context.sourceFile.ast)];
  let offset = shebangEnd(context.sourceFile.source);

  for (const statement of statements) {
    if (!isDirective(context, statement)) break;
    const range = nodeRange(context, statement);
    if (range !== undefined) offset = range.end;
  }

  for (const statement of statements) {
    if (!context.adapter.isImportDeclaration(statement)) continue;
    const range = nodeRange(context, statement);
    if (range !== undefined) offset = Math.max(offset, range.end);
  }

  return offset;
}

function topLevelBindings<RawNode>(context: {
  sourceFile: SourceFile<RawNode>;
  adapter: AstAdapter<RawNode>;
}): Set<string> {
  const bindings = new Set(context.adapter.scopeBindings?.(context.sourceFile.ast) ?? []);
  for (const node of walk(context.sourceFile.ast, context.adapter)) {
    if (!context.adapter.isImportDeclaration(node)) continue;
    for (const specifier of context.adapter.importSpecifiers(node)) {
      const local = context.adapter.importSpecifierLocalName?.(specifier);
      if (local !== undefined) bindings.add(local);
    }
  }
  return bindings;
}

function nodeRange<RawNode>(
  context: { adapter: AstAdapter<RawNode>; sourceIndex: SourceIndex },
  node: RawNode,
) {
  const span = context.adapter.span(node);
  if (span === undefined) return undefined;
  try {
    return context.sourceIndex.toPatchRange(span);
  } catch {
    return undefined;
  }
}

function isDirective<RawNode>(
  context: { adapter: AstAdapter<RawNode>; sourceIndex: SourceIndex },
  node: RawNode,
): boolean {
  const range = nodeRange(context, node);
  if (range === undefined) return false;
  return /^['"][^'"]*['"];?$/.test(context.sourceIndex.text(range).trim());
}

function shebangEnd(source: string): number {
  if (!source.startsWith("#!")) return 0;
  const newline = source.indexOf("\n");
  return newline < 0 ? source.length : newline;
}

function nodeInputSource(value: NodeInput): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if ("nodeInputBrand" in value && value.nodeInputBrand === "template") return value.source;
  if ("valueForAssignment" in value)
    return nodeInputSource(value.valueForAssignment() as NodeInput);
  return (value as NodeCapture).text();
}

function assertIdentifier(value: string): void {
  if (!/^[$_\p{ID_Start}][$_\u200C\u200D\p{ID_Continue}]*$/u.test(value)) {
    throw new TypeError(`Invalid JavaScript identifier: ${value}`);
  }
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

function toDiagnostic(severity: Diagnostic["severity"], reason: unknown, file: string): Diagnostic {
  if (isDiagnosticInput(reason)) {
    return withFile(
      {
        ...reason,
        severity,
        confidence: reason.confidence ?? (severity === "failed" ? "unsafe" : "needs-review"),
      },
      file,
    );
  }
  return {
    code: "engine.internal-error",
    severity,
    file,
    message: reason instanceof Error ? reason.message : String(reason),
    confidence: severity === "failed" ? "unsafe" : "needs-review",
  };
}

function isDiagnosticInput(value: unknown): value is DiagnosticInput {
  if (typeof value !== "object" || value === null) return false;
  const input = value as Partial<DiagnosticInput>;
  return typeof input.code === "string" && typeof input.message === "string";
}

function withFile(diagnostic: Diagnostic, file: string): Diagnostic {
  return diagnostic.file === undefined ? { ...diagnostic, file } : diagnostic;
}

function internalError(error: unknown, file?: string): Diagnostic {
  return {
    code: "engine.internal-error",
    severity: "failed",
    ...(file === undefined ? {} : { file }),
    message: error instanceof Error ? error.message : String(error),
    confidence: "unsafe",
  };
}

function inferSyntax(path: string): "js" | "jsx" | "ts" | "tsx" {
  if (path.endsWith(".tsx")) return "tsx";
  if (path.endsWith(".ts") || path.endsWith(".mts") || path.endsWith(".cts")) {
    return "ts";
  }
  if (path.endsWith(".jsx")) return "jsx";
  return "js";
}
