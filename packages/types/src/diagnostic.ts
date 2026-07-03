import type { PatchRange } from "./span.js";

export type DiagnosticSeverity = "changed" | "skipped" | "review" | "failed";
export type DiagnosticConfidence = "safe" | "likely-safe" | "needs-review" | "unsafe";

export type DiagnosticNamespace =
  | "capture"
  | "match"
  | "where"
  | "reference"
  | "edit"
  | "node"
  | "object"
  | "path"
  | "import"
  | "jsx"
  | "patch"
  | "assert"
  | "project"
  | "engine";

export type DiagnosticCode =
  | "capture.duplicate-name"
  | "path.missing"
  | "path.from-spread"
  | "path.overridden-by-spread"
  | "path.dynamic"
  | "path.ambiguous"
  | "path.unsupported"
  | "path.target-exists"
  | "object.not-object-like"
  | "object.multiple-consumers"
  | "object.imported-object"
  | "object.function-return"
  | "object.conditional"
  | "patch.missing-span"
  | "patch.comment-sensitive"
  | "assert.parse-output"
  | "assert.idempotent"
  | "assert.internal-error"
  | "project.command-failed"
  | "engine.parse-error"
  | "engine.internal-error"
  | `${DiagnosticNamespace}.${string}`;

export interface RelatedLocation {
  file: string;
  range?: PatchRange;
  message: string;
}

export interface Diagnostic {
  code: DiagnosticCode;
  severity: DiagnosticSeverity;
  file?: string;
  range?: PatchRange;
  message: string;
  hint?: string;
  related?: RelatedLocation[];
  confidence: DiagnosticConfidence;
}

export type DiagnosticInput = Pick<Diagnostic, "code" | "message"> &
  Partial<Omit<Diagnostic, "code" | "message">>;
