import type { SourceFile, Span } from "@comorph/types";
import type { BindingKind } from "@comorph/types";

export interface Comment {
  type: string;
  value: string;
  start?: number;
  end?: number;
}

export interface Token {
  type: string;
  value?: string;
  start?: number;
  end?: number;
}

export type ObjectMember<RawNode> =
  | {
      kind: "property";
      node: RawNode;
      key: RawNode;
      value: RawNode;
      computed: boolean;
      shorthand: boolean;
    }
  | {
      kind: "spread";
      node: RawNode;
      argument: RawNode;
    };

export interface AstAdapter<RawNode = unknown> {
  readonly name: string;
  kind(node: RawNode): string;
  span(node: RawNode): Span | undefined;
  children(node: RawNode): Iterable<RawNode>;
  shallowEqual?(left: RawNode, right: RawNode): boolean;
  isProgram(node: RawNode): boolean;
  isIdentifier(node: RawNode): boolean;
  identifierName(node: RawNode): string | undefined;
  isLiteral(node: RawNode): boolean;
  literalValue(node: RawNode): string | number | boolean | null | undefined;
  isStringLiteral(node: RawNode): boolean;
  stringLiteralValue(node: RawNode): string | undefined;
  isObjectExpression(node: RawNode): boolean;
  objectMembers(node: RawNode): readonly ObjectMember<RawNode>[];
  isProperty(node: RawNode): boolean;
  propertyKey(node: RawNode): RawNode | undefined;
  propertyValue(node: RawNode): RawNode | undefined;
  propertyComputed(node: RawNode): boolean;
  propertyShorthand(node: RawNode): boolean;
  isSpreadElement(node: RawNode): boolean;
  spreadArgument(node: RawNode): RawNode | undefined;
  isArrayExpression?(node: RawNode): boolean;
  arrayElements?(node: RawNode): readonly RawNode[];
  isCallExpression(node: RawNode): boolean;
  callCallee(node: RawNode): RawNode | undefined;
  callArguments(node: RawNode): readonly RawNode[];
  isFunction?(node: RawNode): boolean;
  functionId?(node: RawNode): RawNode | undefined;
  functionParams?(node: RawNode): readonly RawNode[];
  functionBody?(node: RawNode): RawNode | undefined;
  functionAsync?(node: RawNode): boolean;
  functionGenerator?(node: RawNode): boolean;
  isVariableDeclarator?(node: RawNode): boolean;
  variableDeclaratorId?(node: RawNode): RawNode | undefined;
  variableDeclaratorInit?(node: RawNode): RawNode | undefined;
  isVariableDeclaration?(node: RawNode): boolean;
  variableDeclarationKind?(node: RawNode): "const" | "let" | "var" | undefined;
  variableDeclarators?(node: RawNode): readonly RawNode[];
  isMemberExpression(node: RawNode): boolean;
  memberObject(node: RawNode): RawNode | undefined;
  memberProperty(node: RawNode): RawNode | undefined;
  memberComputed(node: RawNode): boolean;
  isJsxOpeningElement?(node: RawNode): boolean;
  jsxAttributes?(node: RawNode): readonly RawNode[];
  isJsxSpreadAttribute?(node: RawNode): boolean;
  jsxAttributeName?(node: RawNode): string | undefined;
  jsxAttributeValue?(node: RawNode): RawNode | undefined;
  jsxAttributeExpression?(node: RawNode): RawNode | undefined;
  isJsxElement?(node: RawNode): boolean;
  jsxChildren?(node: RawNode): readonly RawNode[];
  jsxClosingElement?(node: RawNode): RawNode | undefined;
  isImportDeclaration(node: RawNode): boolean;
  importSource(node: RawNode): string | undefined;
  importSpecifiers(node: RawNode): readonly RawNode[];
  importDeclarationKind?(node: RawNode): "value" | "type" | undefined;
  importSpecifierIsTypeOnly?(node: RawNode): boolean;
  importSpecifierKind?(node: RawNode): "default" | "named" | "namespace" | undefined;
  importSpecifierImportedName?(node: RawNode): string | undefined;
  importSpecifierLocalName?(node: RawNode): string | undefined;
  isExportDeclaration?(node: RawNode): boolean;
  exportSource?(node: RawNode): string | undefined;
  exportSpecifiers?(node: RawNode): readonly RawNode[];
  scopeBindings?(node: RawNode): readonly string[] | undefined;
  scopeBinding?(
    node: RawNode,
    name: string,
  ): { kind: BindingKind; declaration: RawNode } | undefined;
  comments?(file: SourceFile<RawNode>): readonly Comment[];
  tokens?(file: SourceFile<RawNode>): readonly Token[];
}
