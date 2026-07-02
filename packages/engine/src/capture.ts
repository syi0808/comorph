import {
  captureRuntime,
  getCaptureRuntime,
  type RuntimeCaptureCarrier,
  type RuntimeCaptureData
} from "@comorph/ast";
import { getCurrentEditSession } from "@comorph/edit";
import type {
  ExpressionCapture,
  ObjectLikeCapture,
  SourceFile,
  Span
} from "@comorph/types";

export class RuntimeExpressionCapture<RawNode>
  implements
    ExpressionCapture<RawNode>,
    ObjectLikeCapture<RawNode>,
    RuntimeCaptureCarrier<RawNode>
{
  readonly objectLikeBrand = true as const;
  readonly [captureRuntime]: RuntimeCaptureData<RawNode>;

  constructor(
    readonly node: RawNode,
    readonly file: SourceFile<RawNode>,
    runtime: RuntimeCaptureData<RawNode>
  ) {
    this[captureRuntime] = runtime;
  }

  raw(): RawNode {
    return this.node;
  }

  expression(): RawNode {
    return this.node;
  }

  span(): Span | undefined {
    return this[captureRuntime].adapter.span(this.node);
  }

  replaceWith(value: unknown): void {
    getCurrentEditSession().addCommand({
      kind: "node.replace",
      target: this,
      value
    });
  }

  structurallyEquals(other: ExpressionCapture<RawNode>): boolean {
    const ownRuntime = this[captureRuntime];
    const otherRuntime = getCaptureRuntime<RawNode>(other);
    const ownSpan = this.span();
    const otherSpan = other.span();
    if (ownSpan === undefined || otherSpan === undefined) {
      return this.node === other.node;
    }
    if (otherRuntime === undefined) return false;

    try {
      const ownRange = ownRuntime.sourceIndex.toPatchRange(ownSpan);
      const otherRange = otherRuntime.sourceIndex.toPatchRange(otherSpan);
      return (
        ownRuntime.sourceIndex.text(ownRange) ===
        otherRuntime.sourceIndex.text(otherRange)
      );
    } catch {
      return false;
    }
  }
}
