import type { CodemodModule } from "@comorph/core";
import { runTransform, type ParserAdapter } from "@comorph/engine";
import type { Diagnostic } from "@comorph/types";
import type { CodemodAssertions, ReproReason } from "./types.js";

export async function verifyOutput(
  transform: CodemodModule,
  parser: ParserAdapter<any>,
  file: { path: string; output: string },
  diagnostics: readonly Diagnostic[],
  assertions: CodemodAssertions | undefined,
): Promise<Diagnostic[]> {
  if (assertions === undefined) return [];
  const failures: Diagnostic[] = [];

  if (
    assertions.noInternalError === true &&
    diagnostics.some((diagnostic) => diagnostic.code === "engine.internal-error")
  ) {
    failures.push(
      assertionDiagnostic(
        "assert.internal-error",
        file.path,
        "The transform reported engine.internal-error.",
      ),
    );
  }

  if (assertions.parseOutput === true) {
    try {
      const parsed = parser.parse({
        path: file.path,
        source: file.output,
        syntax: inferSyntax(file.path),
      });
      const parseError = parsed.diagnostics.find((diagnostic) => diagnostic.severity === "failed");
      if (parseError !== undefined) {
        failures.push(
          assertionDiagnostic(
            "assert.parse-output",
            file.path,
            `The transformed output could not be parsed: ${parseError.message}`,
          ),
        );
      }
    } catch (error) {
      failures.push(
        assertionDiagnostic(
          "assert.parse-output",
          file.path,
          `The output parser threw: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
    }
  }

  if (assertions.idempotent === true) {
    const second = await runTransform({
      transform,
      parser,
      files: [{ path: file.path, source: file.output }],
    });
    if (second.files[0]?.output !== file.output) {
      failures.push(
        assertionDiagnostic(
          "assert.idempotent",
          file.path,
          "Applying the transform to its output produced another change.",
        ),
      );
    }
    if (
      assertions.noInternalError === true &&
      second.diagnostics.some((diagnostic) => diagnostic.code === "engine.internal-error")
    ) {
      failures.push(
        assertionDiagnostic(
          "assert.internal-error",
          file.path,
          "The idempotency pass reported engine.internal-error.",
        ),
      );
    }
  }

  return deduplicateDiagnostics(failures);
}

export function reasonForDiagnostic(diagnostic: Diagnostic): ReproReason | undefined {
  if (diagnostic.code === "assert.parse-output") return "parse-output-failed";
  if (diagnostic.code === "assert.idempotent") return "idempotent-failed";
  if (
    diagnostic.code === "engine.internal-error" ||
    diagnostic.code === "assert.internal-error" ||
    diagnostic.code === "patch.overlap" ||
    diagnostic.code === "patch.missing-span"
  ) {
    return "internal-error";
  }
  return undefined;
}

export function inferSyntax(path: string): "js" | "jsx" | "ts" | "tsx" {
  if (path.endsWith(".tsx")) return "tsx";
  if (path.endsWith(".ts") || path.endsWith(".mts") || path.endsWith(".cts")) return "ts";
  if (path.endsWith(".jsx")) return "jsx";
  return "js";
}

function assertionDiagnostic(
  code: "assert.parse-output" | "assert.idempotent" | "assert.internal-error",
  file: string,
  message: string,
): Diagnostic {
  return {
    code,
    severity: "failed",
    file,
    message,
    confidence: "unsafe",
  };
}

function deduplicateDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  const seen = new Set<string>();
  return diagnostics.filter((diagnostic) => {
    const key = `${diagnostic.code}\0${diagnostic.file ?? ""}\0${diagnostic.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
