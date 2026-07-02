import type { Diagnostic } from "@comorph/types";
import { createFileSelector, type FileSelector } from "./files.js";
import { TransformRegistry } from "./registry.js";

export interface CodemodContext {
  files: FileSelector;
  report: ReportApi;
}

export interface ReportApi {
  diagnostic(diagnostic: Diagnostic): void;
}

export interface CodemodModule {
  readonly name: string;
  setup(context: CodemodContext): void;
}

export function codemod(
  name: string,
  setup: (context: CodemodContext) => void,
): CodemodModule {
  if (name.trim().length === 0) {
    throw new TypeError("A codemod name must not be empty.");
  }
  return { name, setup };
}

export function createCodemodContext(
  registry: TransformRegistry,
): CodemodContext {
  return {
    files: createFileSelector(registry),
    report: {
      diagnostic(diagnostic) {
        registry.addDiagnostic(diagnostic);
      }
    }
  };
}
