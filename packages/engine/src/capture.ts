import {
  captureRuntime,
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
  implements ExpressionCapture<RawNode>, ObjectLikeCapture<RawNode>,
    RuntimeCaptureCarrier<RawNode>
{
  readonly objectLikeBrand = true as const;
  readonly [captureRuntime]: RuntimeCaptureData<RawNode>;

  constructor(
    readonly node: RawNode,
    readonly file: SourceFile<RawNode>,
    runtime: RuntimeCaptureData<RawNode>,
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
    const ownSpan = this.span();
    const otherSpan = other.span();
    if (ownSpan === undefined || otherSpan === undefined) {
      return this.node === other.node;
    }
    const ownRange = this[captureRuntime].sourceIndex.toPatchRange(ownSpan);
    return (
      this[captureRuntime].sourceIndex.text(ownRange) ===
      this[captureRuntime].sourceIndex.text(
        this[captureRuntime].sourceIndex.toPatchRange(otherSpan),
      )
    );
  }
}
