import type { Diagnostic } from "@comorph/types";

export class SkipEditSignal {
  readonly kind = "skip-edit";
  constructor(readonly diagnostic: Diagnostic) {}
}

export class ReviewEditSignal {
  readonly kind = "review-edit";
  constructor(readonly diagnostic: Diagnostic) {}
}

export class FailEditSignal {
  readonly kind = "fail-edit";
  constructor(readonly diagnostic: Diagnostic) {}
}

export type EditSignal = SkipEditSignal | ReviewEditSignal | FailEditSignal;

export function isEditSignal(error: unknown): error is EditSignal {
  return (
    error instanceof SkipEditSignal ||
    error instanceof ReviewEditSignal ||
    error instanceof FailEditSignal
  );
}

export function signalToDiagnostic(signal: EditSignal): Diagnostic {
  return signal.diagnostic;
}
