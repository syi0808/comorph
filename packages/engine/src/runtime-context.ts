import type { AstAdapter } from "@comorph/ast";
import type { Diagnostic, LanguageId, NodeInput, Pattern, SourceFile } from "@comorph/types";

export interface ParserAdapter<RawNode = unknown> {
  readonly name: string;
  readonly ast: AstAdapter<RawNode>;
  parse(input: ParseInput): ParseResult<RawNode>;
}

export interface MatcherAdapter<RawNode = unknown> {
  matches(pattern: Pattern, node: RawNode): boolean;
}

export interface BuilderAdapter<RawNode = unknown> {
  build(input: NodeInput): RawNode;
}

export interface ScopeAdapter<RawNode = unknown> {
  binding(node: RawNode, name: string): unknown;
}

export interface PatchAdapter<RawNode = unknown> {
  print(node: RawNode): string;
}

export interface LanguageAdapter<RawNode = unknown> extends ParserAdapter<RawNode> {
  readonly id: LanguageId;
  readonly matcher?: MatcherAdapter<RawNode>;
  readonly builder?: BuilderAdapter<RawNode>;
  readonly scope?: ScopeAdapter<RawNode>;
  readonly patch?: PatchAdapter<RawNode>;
}

export interface ParseInput {
  path: string;
  source: string;
  syntax: "js" | "jsx" | "ts" | "tsx";
}

export interface ParseResult<RawNode> {
  file: SourceFile<RawNode>;
  diagnostics: Diagnostic[];
  moduleInfo?: ModuleInfo;
}

export interface ModuleInfo {
  imports: unknown[];
  exports: unknown[];
}
