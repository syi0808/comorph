import type { SourceFile } from "./source.js";
import type { Span } from "./span.js";

export type CaptureMap = Record<string, unknown>;

export type ReferenceKind =
  | "identifier"
  | "member"
  | "call-callee"
  | "import-specifier"
  | "export-specifier";

export interface ReferenceCaptureOptions {
  expectedName?: string;
  kind?: ReferenceKind | readonly ReferenceKind[];
}

export type ReferencePositionHint =
  | "call-callee"
  | "call-argument"
  | "member-object"
  | "member-property"
  | "standalone-expression"
  | "import-specifier"
  | "export-specifier"
  | "unknown";

export type BindingKind =
  | "import"
  | "const"
  | "let"
  | "var"
  | "function"
  | "class"
  | "parameter"
  | "global"
  | "unknown";

export type ImportBindingKind = "default" | "named" | "namespace";

export interface ImportBinding {
  source: string;
  kind: ImportBindingKind;
  imported: string | "default" | "*";
  local: string;
}

export interface NodeCapture<RawNode = unknown> {
  readonly node: RawNode;
  readonly file: SourceFile<RawNode>;
  raw(): RawNode;
  span(): Span | undefined;
  replaceWith(value: unknown): void;
}

export interface ExpressionCapture<RawNode = unknown> extends NodeCapture<RawNode> {
  expression(): RawNode;
  structurallyEquals(other: ExpressionCapture<RawNode>): boolean;
}

export interface ObjectLikeCapture<RawNode = unknown> extends ExpressionCapture<RawNode> {
  readonly objectLikeBrand: true;
}

export interface BindingReference<RawNode = unknown> {
  name(): string;
  kind(): BindingKind;
  declaration(): NodeCapture<RawNode> | undefined;
  references(): readonly ReferenceCapture<RawNode>[];
  isImport(): boolean;
  importBinding(): ImportBinding | undefined;
  isShadowedAt(node: NodeCapture<RawNode>): boolean;
}

export interface ReferenceCapture<RawNode = unknown> extends NodeCapture<RawNode> {
  readonly referenceBrand: true;
  name(): string;
  binding(): BindingReference<RawNode> | undefined;
  importedFrom(source: string, imported?: string): boolean;
  importedAsDefaultFrom(source: string): boolean;
  importedAsNamespaceFrom(source: string): boolean;
  isLocalBinding(): boolean;
  isGlobal(): boolean;
  isShadowed(): boolean;
  declaration(): NodeCapture<RawNode> | undefined;
  references(): readonly ReferenceCapture<RawNode>[];
}

export interface SymbolContext<RawNode = unknown> {
  reference(name: string): ReferenceCapture<RawNode> | undefined;
  references(name: string): readonly ReferenceCapture<RawNode>[];
}

export interface OptionalCapture<T> {
  value: T | undefined;
}
