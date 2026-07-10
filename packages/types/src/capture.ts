import type { SourceFile } from "./source.js";
import type { Span } from "./span.js";

export type CaptureMap = Record<string, unknown>;

export type ReferenceKind =
  | "identifier"
  | "member"
  | "call-callee"
  | "member-object"
  | "member-property"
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
export type LanguageId = string;
export type NodeKind = string;
export type LiteralValue = string | number | boolean | null;

export interface ReplaceImportInput {
  to: string;
  imported?: string;
  local?: string;
  preserveLocalName?: boolean;
}

export interface TemplateNode {
  readonly source: string;
  readonly nodeInputBrand: "template";
}

export interface DomainValue {
  valueForAssignment(): unknown;
}

export type NodeInput = NodeCapture | TemplateNode | DomainValue | LiteralValue;

export interface ImportBinding {
  source: string;
  kind: ImportBindingKind;
  imported: string | "default" | "*";
  local: string;
}

export interface NodeCapture<RawNode = unknown> {
  readonly node: RawNode;
  readonly file: SourceFile<RawNode>;
  kind(): string;
  language(): LanguageId;
  raw(): RawNode;
  span(): Span | undefined;
  text(): string;
  parent(): NodeCapture<RawNode> | undefined;
  ancestors(): NodeCapture<RawNode>[];
  children(): NodeCapture<RawNode>[];
  is(kind: NodeKind): boolean;
  as<T extends NodeCapture<RawNode>>(kind: NodeKind): T | undefined;
  replaceWith(value: NodeInput): void;
  remove(): void;
  before(value: NodeInput): void;
  after(value: NodeInput): void;
  structurallyEquals(other: NodeCapture<RawNode>): boolean;
}

export interface ExpressionCapture<RawNode = unknown> extends NodeCapture<RawNode> {
  expression(): RawNode;
  structurallyEquals(other: ExpressionCapture<RawNode>): boolean;
}

export interface ObjectLikeCapture<RawNode = unknown> extends ExpressionCapture<RawNode> {
  readonly objectLikeBrand: true;
}

export type StaticPathResult =
  | { kind: "value"; value: string }
  | { kind: "unknown" }
  | { kind: "ambiguous" };

export interface ObjectPropertyCapture<RawNode = unknown> extends NodeCapture<RawNode> {
  readonly objectPropertyBrand: true;
  key(): string | undefined;
  value(): ExpressionCapture<RawNode>;
  rename(newKey: string): PropertyEditResult;
  setValue(value: NodeInput): PropertyEditResult;
  remove(): PropertyEditResult;
  parentObject(): ObjectLikeCapture<RawNode>;
  staticPath(): StaticPathResult;
}

export interface PropertyEditResult {
  readonly kind: "ok";
  valueOrSkip(message?: string): void;
  valueOrReview(message?: string): void;
  valueOrFail(message?: string): void;
}

export interface StatementCapture<RawNode = unknown> extends NodeCapture<RawNode> {
  readonly statementBrand: true;
}

export interface DeclarationCapture<RawNode = unknown> extends StatementCapture<RawNode> {
  readonly declarationBrand: true;
}

export interface IdentifierCapture<RawNode = unknown> extends ExpressionCapture<RawNode> {
  readonly identifierBrand: true;
  name(): string;
  rename(name: string): void;
  binding(): BindingReference<RawNode> | undefined;
}

export interface LiteralCapture<RawNode = unknown> extends ExpressionCapture<RawNode> {
  readonly literalBrand: true;
  value(): string | number | boolean | null;
}

export interface NodeListCapture<Item extends NodeCapture<any> = NodeCapture> {
  readonly listBrand: true;
  readonly items: readonly Item[];
  at(index: number): Item | undefined;
}

export interface ParamListCapture extends NodeListCapture {}
export interface ListEditResult {
  readonly kind: "ok" | "missing";
  valueOrSkip(message?: string): void;
  valueOrReview(message?: string): void;
  valueOrFail(message?: string): void;
}

export interface ArgumentListCapture<RawNode = unknown> extends NodeListCapture<
  ExpressionCapture<RawNode>
> {
  set(index: number, value: NodeInput): void;
  replace(index: number, value: NodeInput): ListEditResult;
  setDefault(index: number, value: NodeInput): void;
  append(value: NodeInput): void;
  remove(index: number): ListEditResult;
  rest(start: number): readonly ExpressionCapture<RawNode>[];
}
export interface BodyCapture extends NodeListCapture<StatementCapture> {}
export interface JsxPropsCapture extends NodeListCapture {}
export interface ImportSpecifiersCapture extends NodeListCapture {}
export interface ExportSpecifiersCapture extends NodeListCapture {}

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
  rename(name: string): void;
  replaceName(name: string): void;
  replaceImport(input: ReplaceImportInput): void;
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
