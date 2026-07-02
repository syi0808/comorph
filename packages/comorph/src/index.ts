export { codemod } from "@comorph/core";
export { object, policy } from "@comorph/domain-object";
export {
  runTransform,
  type RunFileResult,
  type RunTransformOptions,
  type RunTransformResult
} from "@comorph/engine";
export { createOxcParser } from "@comorph/parser-oxc";
export {
  call,
  capture,
  expr,
  objectExpr,
  stmt
} from "@comorph/pattern";
export type {
  Diagnostic,
  DiagnosticCode,
  ExpressionCapture,
  NodeCapture,
  ObjectLikeCapture,
  PatchRange,
  Span
} from "@comorph/types";
