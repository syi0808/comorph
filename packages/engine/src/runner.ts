import { createSourceIndex } from "@comorph/ast";
import { createCodemodContext, TransformRegistry, type CodemodModule } from "@comorph/core";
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
import type { CaptureMap, Diagnostic, DiagnosticInput } from "@comorph/types";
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
              createEditContext(match.captures, match.target, registry, input.path),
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

function createEditContext(
  captures: CaptureMap,
  target: import("@comorph/types").NodeCapture,
  registry: TransformRegistry,
  file: string,
): CaptureMap {
  return {
    ...captures,
    target,
    skip(reason: unknown): never {
      throw new SkipEditSignal(toDiagnostic("skipped", reason, file));
    },
    review(reason: unknown): never {
      throw new ReviewEditSignal(toDiagnostic("review", reason, file));
    },
    fail(reason: unknown): never {
      throw new FailEditSignal(toDiagnostic("failed", reason, file));
    },
    diagnostic(input: DiagnosticInput): void {
      registry.addDiagnostic(
        withFile(
          {
            severity: input.severity ?? "review",
            confidence: input.confidence ?? "needs-review",
            ...input,
          },
          file,
        ),
      );
    },
  };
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
