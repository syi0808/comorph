import type { CaptureMap, ReferenceCaptureOptions } from "./capture.js";

export type PatternKind =
  | "call"
  | "expr"
  | "stmt"
  | "decl"
  | "objectExpr"
  | "objectProperty"
  | "arrayExpr"
  | "jsx"
  | "jsxElement"
  | "importDecl"
  | "exportDecl";

export interface PatternPart {
  readonly kind: string;
}

export interface PatternCompilation {
  readonly strings: readonly string[];
  readonly parts: readonly PatternPart[];
}

export interface Pattern<Captures extends CaptureMap = CaptureMap> {
  readonly kind: "pattern";
  readonly nodeInputBrand: "template";
  readonly patternKind: PatternKind;
  readonly source: string;
  readonly captures: Captures;
  readonly captureNames: readonly string[];
  readonly compiled: PatternCompilation;
}

export interface Capture<
  Name extends string,
  Value,
  InnerCaptures extends CaptureMap = Record<never, never>,
> extends PatternPart {
  readonly kind: "capture";
  readonly name: Name;
  readonly captureType:
    | "expression"
    | "node"
    | "statement"
    | "declaration"
    | "identifier"
    | "literal"
    | "object-like"
    | "reference"
    | "params"
    | "args"
    | "body"
    | "props"
    | "imports"
    | "exports"
    | "optional"
    | "many";
  readonly valueType?: Value;
  readonly innerPattern?: Pattern<InnerCaptures>;
  readonly innerCapture?: Capture<string, unknown>;
  readonly referenceOptions?: ReferenceCaptureOptions;
}

export type PatternCaptures<P> = P extends Pattern<infer Captures> ? Captures : never;
