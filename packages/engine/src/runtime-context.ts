import type { AstAdapter } from "@comorph/ast";
import type { Diagnostic, SourceFile } from "@comorph/types";

export interface ParserAdapter<RawNode = unknown> {
  readonly name: string;
  readonly ast: AstAdapter<RawNode>;
  parse(input: ParseInput): ParseResult<RawNode>;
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
