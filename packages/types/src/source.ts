export interface SourceFile<RawNode = unknown> {
  path: string;
  source: string;
  ast: RawNode;
}
