import type { SourceFile, Span } from "@comorph/types";
import type { AstAdapter } from "./adapter.js";
import type { ParentMap } from "./parent-map.js";
import type { SourceIndex } from "./source-index.js";

export interface NodeHandle<RawNode = unknown> {
  readonly file: SourceFile<RawNode>;
  readonly node: RawNode;
  readonly adapter: AstAdapter<RawNode>;
  kind(): string;
  span(): Span | undefined;
  raw(): RawNode;
}

export const captureRuntime = Symbol.for("@comorph/capture-runtime");

export interface RuntimeCaptureData<RawNode = unknown> {
  readonly adapter: AstAdapter<RawNode>;
  readonly sourceIndex: SourceIndex;
  readonly parentMap?: ParentMap<RawNode>;
}

export interface RuntimeCaptureCarrier<RawNode = unknown> {
  readonly [captureRuntime]: RuntimeCaptureData<RawNode>;
}

export function getCaptureRuntime<RawNode>(
  value: unknown,
): RuntimeCaptureData<RawNode> | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  return (value as Partial<RuntimeCaptureCarrier<RawNode>>)[captureRuntime];
}
