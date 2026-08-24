import type { Diagnostic } from "@comorph/types";

export class DuplicateCaptureNameError extends Error {
  readonly diagnostic: Diagnostic;

  constructor(readonly captureName: string) {
    super(`Duplicate capture name "${captureName}" is not allowed.`);
    this.name = "DuplicateCaptureNameError";
    this.diagnostic = {
      code: "capture.duplicate-name",
      severity: "failed",
      message: this.message,
      confidence: "unsafe",
    };
  }
}

export function assertUniqueCaptureNames(names: readonly string[]): void {
  const seen = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) throw new DuplicateCaptureNameError(name);
    seen.add(name);
  }
}
