import type { SourceFile } from "./source.js";
import type { Span } from "./span.js";

export type CaptureMap = Record<string, unknown>;

export interface NodeCapture<RawNode = unknown> {
  readonly node: RawNode;
  readonly file: SourceFile<RawNode>;
  raw(): RawNode;
  span(): Span | undefined;
  replaceWith(value: unknown): void;
}

export interface ExpressionCapture<RawNode = unknown>
  extends NodeCapture<RawNode> {
  expression(): RawNode;
  structurallyEquals(other: ExpressionCapture<RawNode>): boolean;
}

export interface ObjectLikeCapture<RawNode = unknown>
  extends ExpressionCapture<RawNode> {
  readonly objectLikeBrand: true;
}

export interface OptionalCapture<T> {
  value: T | undefined;
}
