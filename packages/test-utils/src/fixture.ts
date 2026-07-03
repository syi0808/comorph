import type { ParserAdapter } from "@comorph/engine";
import type { Diagnostic } from "@comorph/types";

export interface CodemodAssertions {
  parseOutput?: boolean;
  idempotent?: boolean;
  noInternalError?: boolean;
}

export type ExpectedDiagnostic = Pick<Diagnostic, "code" | "severity"> &
  Partial<Omit<Diagnostic, "code" | "severity">>;

export interface CodemodFixture {
  name: string;
  input: string;
  output?: string;
  unchanged?: boolean;
  parser?: ParserAdapter<any>;
  fileName?: string;
  diagnostics?: readonly ExpectedDiagnostic[];
  assert?: CodemodAssertions;
}

/**
 * @deprecated Use {@link CodemodFixture}. `path` remains supported for existing
 * fixtures and is treated as `fileName`.
 */
export interface TransformFixture {
  readonly name: string;
  readonly path?: string;
  readonly input: string;
  readonly output: string;
  readonly diagnosticCodes?: readonly string[];
}
