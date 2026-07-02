import {
  FailEditSignal,
  ReviewEditSignal,
  SkipEditSignal
} from "@comorph/edit";
import type {
  Diagnostic,
  DiagnosticCode,
  ExpressionCapture
} from "@comorph/types";

export interface ValueResult<T> {
  readonly kind: string;
  valueOrSkip(message?: string): T;
  valueOrReview(message?: string): T;
  valueOrFail(message?: string): T;
}

export interface PathOrigin {
  kind:
    | "direct-property"
    | "shorthand-property"
    | "static-computed-property"
    | "const-object";
}

export interface TakenValue extends ValueResult<TakenValue> {
  readonly kind: "value";
  value(): ExpressionCapture;
  valueForAssignment(): ExpressionCapture;
  origin(): PathOrigin;
}

export type PathFailureKind =
  | "missing"
  | "from-spread"
  | "overridden-by-spread"
  | "dynamic"
  | "ambiguous"
  | "multiple-consumers"
  | "unsupported";

export interface PathFailure extends ValueResult<never> {
  readonly kind: PathFailureKind;
  readonly path: string;
  skip(message?: string): never;
  review(message?: string): never;
  fail(message?: string): never;
}

export type PathTakeResult = TakenValue | PathFailure;

export function createTakenValue(input: {
  expression: ExpressionCapture;
  origin: PathOrigin;
}): TakenValue {
  return {
    kind: "value",
    value: () => input.expression,
    valueForAssignment: () => input.expression,
    origin: () => input.origin,
    valueOrSkip() {
      return this;
    },
    valueOrReview() {
      return this;
    },
    valueOrFail() {
      return this;
    }
  };
}

export function createPathFailure(
  kind: PathFailureKind,
  path: string,
): PathFailure {
  const createDiagnostic = (
    severity: Diagnostic["severity"],
    message?: string,
  ): Diagnostic => ({
    code: codeForFailure(kind),
    severity,
    message: message ?? defaultMessage(kind, path),
    confidence:
      severity === "failed"
        ? "unsafe"
        : severity === "review"
          ? "needs-review"
          : "safe"
  });

  return {
    kind,
    path,
    skip(message) {
      throw new SkipEditSignal(createDiagnostic("skipped", message));
    },
    review(message) {
      throw new ReviewEditSignal(createDiagnostic("review", message));
    },
    fail(message) {
      throw new FailEditSignal(createDiagnostic("failed", message));
    },
    valueOrSkip(message) {
      return this.skip(message);
    },
    valueOrReview(message) {
      return this.review(message);
    },
    valueOrFail(message) {
      return this.fail(message);
    }
  };
}

function codeForFailure(kind: PathFailureKind): DiagnosticCode {
  const codes: Record<PathFailureKind, DiagnosticCode> = {
    missing: "path.missing",
    "from-spread": "path.from-spread",
    "overridden-by-spread": "path.overridden-by-spread",
    dynamic: "path.dynamic",
    ambiguous: "path.ambiguous",
    "multiple-consumers": "object.multiple-consumers",
    unsupported: "path.unsupported"
  };
  return codes[kind];
}

function defaultMessage(kind: PathFailureKind, path: string): string {
  const messages: Record<PathFailureKind, string> = {
    missing: `Object path "${path}" does not exist.`,
    "from-spread": `Object path "${path}" may come from a spread.`,
    "overridden-by-spread":
      `Object path "${path}" may be overridden by a later spread.`,
    dynamic: `Object path "${path}" depends on a dynamic property key.`,
    ambiguous: `Object path "${path}" resolves to multiple properties.`,
    "multiple-consumers": `Object path "${path}" has multiple consumers.`,
    unsupported: `Object path "${path}" cannot be edited safely.`
  };
  return messages[kind];
}
