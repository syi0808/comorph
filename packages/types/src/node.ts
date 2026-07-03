import type {
  ArgumentListCapture,
  BindingReference,
  NodeCapture,
  ParamListCapture,
} from "./capture.js";

export interface AstNode<RawNode = unknown> extends NodeCapture<RawNode> {}
export interface ExpressionNode<RawNode = unknown> extends AstNode<RawNode> {}

export interface IdentifierNode<RawNode = unknown> extends ExpressionNode<RawNode> {
  name(): string;
  rename(name: string): void;
  binding(): BindingReference<RawNode> | undefined;
}

export interface LiteralNode<RawNode = unknown> extends ExpressionNode<RawNode> {
  value(): string | number | boolean | null;
}

export interface CallNode<RawNode = unknown> extends ExpressionNode<RawNode> {
  callee(): ExpressionNode<RawNode>;
  args(): ArgumentListCapture;
  isCalled(name: string): boolean;
  importedFrom(source: string, imported?: string): boolean;
}

export interface MemberNode<RawNode = unknown> extends ExpressionNode<RawNode> {
  object(): ExpressionNode<RawNode>;
  property(): ExpressionNode<RawNode>;
  computed(): boolean;
  path(): string | undefined;
}

export interface FunctionNode<RawNode = unknown> extends AstNode<RawNode> {
  name(): IdentifierNode<RawNode> | undefined;
  params(): ParamListCapture;
  body(): AstNode<RawNode>;
  isAsync(): boolean;
  isGenerator(): boolean;
}

export interface VariableDeclarationNode<RawNode = unknown> extends AstNode<RawNode> {
  declarationKind(): "const" | "let" | "var";
  declarators(): AstNode<RawNode>[];
}

export interface ImportDeclarationNode<RawNode = unknown> extends AstNode<RawNode> {
  source(): string;
  specifiers(): AstNode<RawNode>[];
  addNamed(imported: string, local?: string): void;
  addDefault(local: string): void;
  addNamespace(local: string): void;
  removeIfEmpty(): void;
}

export interface ExportDeclarationNode<RawNode = unknown> extends AstNode<RawNode> {
  source(): string | undefined;
  specifiers(): AstNode<RawNode>[];
}
