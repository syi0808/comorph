import { getCaptureRuntime, type AstAdapter, type SourceIndex } from "@comorph/ast";
import { getCurrentEditSession } from "@comorph/edit";
import type { ArgumentListCapture, NodeCapture, NodeInput, PatchRange } from "@comorph/types";

interface ListCarrier {
  node: unknown;
  items: readonly NodeCapture[];
}

export interface CallArgsEditor {
  get(index: number): NodeCapture | undefined;
  take(index: number): NodeCapture | undefined;
  set(index: number, value: NodeInput): void;
  append(value: NodeInput): void;
  remove(index: number): void;
}

export function callArgs(input: NodeCapture | ArgumentListCapture): CallArgsEditor {
  return new CallArgsEditorImpl(input as NodeCapture | (ArgumentListCapture & ListCarrier));
}

class CallArgsEditorImpl implements CallArgsEditor {
  private readonly adapter: AstAdapter;
  private readonly sourceIndex: SourceIndex;
  private readonly owner: unknown;
  private readonly nodes: readonly unknown[];
  private readonly captures: readonly NodeCapture[];

  constructor(input: NodeCapture | (ArgumentListCapture & ListCarrier)) {
    const runtime = getCaptureRuntime(input);
    if (runtime === undefined) {
      throw new TypeError("callArgs() requires a runtime call or args capture.");
    }
    this.adapter = runtime.adapter;
    this.sourceIndex = runtime.sourceIndex;
    this.owner = input.node;
    if (isListCarrier(input)) {
      this.captures = input.items;
      this.nodes = input.items.map((item) => item.raw());
    } else {
      if (!this.adapter.isCallExpression(this.owner)) {
        throw new TypeError("callArgs() requires a CallExpression node.");
      }
      this.nodes = this.adapter.callArguments(this.owner);
      const children = input.children();
      this.captures = this.nodes.map((node) => {
        const capture = children.find((child) => child.raw() === node);
        if (capture === undefined) {
          throw new TypeError("Call argument is missing from node traversal.");
        }
        return capture;
      });
    }
  }

  get(index: number): NodeCapture | undefined {
    return this.captures.at(index);
  }

  take(index: number): NodeCapture | undefined {
    const value = this.get(index);
    if (value !== undefined) this.remove(index);
    return value;
  }

  set(index: number, value: NodeInput): void {
    const target = this.get(index);
    if (target === undefined) {
      throw new RangeError(`Call argument index ${index} does not exist.`);
    }
    target.replaceWith(value);
  }

  append(value: NodeInput): void {
    const ownerRange = nodeRange(this.adapter, this.sourceIndex, this.owner);
    if (ownerRange === undefined) throw new TypeError("Call expression has no source range.");
    const text = this.sourceIndex.text(ownerRange);
    const close = text.lastIndexOf(")");
    if (close < 0) throw new TypeError("Call expression has no closing parenthesis.");
    const beforeClose = text.slice(0, close);
    const separator =
      this.nodes.length === 0 ? "" : beforeClose.trimEnd().endsWith(",") ? " " : ", ";
    getCurrentEditSession().addCommand({
      kind: "source.replace",
      range: {
        start: ownerRange.start + close,
        end: ownerRange.start + close,
      },
      replacement: `${separator}${nodeInputSource(value)}`,
    });
  }

  remove(index: number): void {
    const range = listRemovalRange(this.adapter, this.sourceIndex, this.nodes, index);
    if (range === undefined) {
      if (index < 0 || index >= this.nodes.length) return;
      throw new TypeError(`Call argument ${index} has no safe source range.`);
    }
    getCurrentEditSession().addCommand({
      kind: "source.replace",
      range,
      replacement: "",
    });
  }
}

function isListCarrier(
  value: NodeCapture | (ArgumentListCapture & ListCarrier),
): value is ArgumentListCapture & ListCarrier {
  return "items" in value && Array.isArray(value.items);
}

export function listRemovalRange(
  adapter: AstAdapter,
  sourceIndex: SourceIndex,
  nodes: readonly unknown[],
  index: number,
): PatchRange | undefined {
  const target = nodes.at(index);
  if (target === undefined) return undefined;
  const targetRange = nodeRange(adapter, sourceIndex, target);
  if (targetRange === undefined) return undefined;
  const next = nodes[index + 1];
  if (next !== undefined) {
    const nextRange = nodeRange(adapter, sourceIndex, next);
    return nextRange === undefined ? undefined : { start: targetRange.start, end: nextRange.start };
  }
  const previous = nodes[index - 1];
  if (previous !== undefined) {
    const previousRange = nodeRange(adapter, sourceIndex, previous);
    return previousRange === undefined
      ? undefined
      : { start: previousRange.end, end: targetRange.end };
  }
  return targetRange;
}

export function nodeInputSource(value: NodeInput): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if ("nodeInputBrand" in value && value.nodeInputBrand === "template") {
    return value.source;
  }
  if ("valueForAssignment" in value) {
    return nodeInputSource(value.valueForAssignment() as NodeInput);
  }
  return (value as NodeCapture).text();
}

export function nodeRange(
  adapter: AstAdapter,
  sourceIndex: SourceIndex,
  node: unknown,
): PatchRange | undefined {
  const span = adapter.span(node);
  if (span === undefined) return undefined;
  try {
    return sourceIndex.toPatchRange(span);
  } catch {
    return undefined;
  }
}
