import {
  captureRuntime,
  getCaptureRuntime,
  type RuntimeCaptureCarrier,
  type RuntimeCaptureData,
} from "@comorph/ast";
import { getCurrentEditSession } from "@comorph/edit";
import type {
  BindingReference,
  ExpressionCapture,
  ObjectLikeCapture,
  ReferenceCapture,
  SourceFile,
  Span,
} from "@comorph/types";

export class RuntimeExpressionCapture<RawNode>
  implements ExpressionCapture<RawNode>, ObjectLikeCapture<RawNode>, RuntimeCaptureCarrier<RawNode>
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
      value,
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
      return ownRuntime.sourceIndex.text(ownRange) === otherRuntime.sourceIndex.text(otherRange);
    } catch {
      return false;
    }
  }
}

export class RuntimeReferenceCapture<RawNode>
  implements ReferenceCapture<RawNode>, RuntimeCaptureCarrier<RawNode>
{
  readonly referenceBrand = true as const;
  readonly [captureRuntime]: RuntimeCaptureData<RawNode>;

  constructor(
    readonly node: RawNode,
    readonly file: SourceFile<RawNode>,
    runtime: RuntimeCaptureData<RawNode>,
    private readonly referenceName: string,
    private readonly resolvedBinding: BindingReference<RawNode> | undefined,
    private readonly shadowed: boolean,
  ) {
    this[captureRuntime] = runtime;
  }

  raw(): RawNode {
    return this.node;
  }

  span(): Span | undefined {
    return this[captureRuntime].adapter.span(this.node);
  }

  replaceWith(value: unknown): void {
    getCurrentEditSession().addCommand({
      kind: "node.replace",
      target: this,
      value,
    });
  }

  name(): string {
    return this.referenceName;
  }

  binding(): BindingReference<RawNode> | undefined {
    return this.resolvedBinding;
  }

  importedFrom(source: string, imported?: string): boolean {
    const binding = this.resolvedBinding?.importBinding();
    return binding?.source === source && (imported === undefined || binding.imported === imported);
  }

  importedAsDefaultFrom(source: string): boolean {
    const binding = this.resolvedBinding?.importBinding();
    return binding?.source === source && binding.kind === "default";
  }

  importedAsNamespaceFrom(source: string): boolean {
    const binding = this.resolvedBinding?.importBinding();
    return binding?.source === source && binding.kind === "namespace";
  }

  isLocalBinding(): boolean {
    const kind = this.resolvedBinding?.kind();
    return kind !== undefined && kind !== "import" && kind !== "global" && kind !== "unknown";
  }

  isGlobal(): boolean {
    return this.resolvedBinding?.kind() === "global";
  }

  isShadowed(): boolean {
    return this.shadowed;
  }

  declaration() {
    return this.resolvedBinding?.declaration();
  }

  references(): readonly ReferenceCapture<RawNode>[] {
    return this.resolvedBinding?.references() ?? [];
  }
}
