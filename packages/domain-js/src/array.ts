import { getCaptureRuntime, type AstAdapter, type SourceIndex } from "@comorph/ast";
import { getCurrentEditSession } from "@comorph/edit";
import type { NodeCapture, NodeInput, NodeListCapture } from "@comorph/types";
import { nodeInputSource, nodeRange } from "./call.js";

interface ListCarrier {
  node: unknown;
  items: readonly NodeCapture[];
}

export interface ArrayElementsEditor {
  readonly items: readonly NodeCapture[];
  get(index: number): NodeCapture | undefined;
  take(index: number): NodeCapture | undefined;
  set(index: number, value: NodeInput): void;
  append(value: NodeInput): void;
  remove(index: number): void;
  replaceAll(values: readonly NodeInput[]): void;
}

export function arrayElements(input: NodeCapture | NodeListCapture): ArrayElementsEditor {
  return new ArrayElementsEditorImpl(input as NodeCapture | (NodeListCapture & ListCarrier));
}

class ArrayElementsEditorImpl implements ArrayElementsEditor {
  private readonly adapter: AstAdapter;
  private readonly sourceIndex: SourceIndex;
  private readonly owner: unknown;
  private readonly nodes: readonly unknown[];
  private readonly captures: readonly NodeCapture[];
  private pendingItems?: NodeInput[];

  get items(): readonly NodeCapture[] {
    return this.captures;
  }

  constructor(input: NodeCapture | (NodeListCapture & ListCarrier)) {
    const runtime = getCaptureRuntime(input);
    if (runtime === undefined) {
      throw new TypeError("arrayElements() requires a runtime array or elements capture.");
    }
    this.adapter = runtime.adapter;
    this.sourceIndex = runtime.sourceIndex;
    this.owner = input.node;
    if (isListCarrier(input)) {
      this.captures = input.items;
      this.nodes = input.items.map((item) => item.raw());
    } else {
      if (this.adapter.isArrayExpression?.(this.owner) !== true) {
        throw new TypeError("arrayElements() requires an ArrayExpression node.");
      }
      this.nodes = this.adapter.arrayElements?.(this.owner) ?? [];
      const children = input.children();
      this.captures = this.nodes.map((node) => {
        const capture = children.find((child) => child.raw() === node);
        if (capture === undefined) {
          throw new TypeError("Array element is missing from node traversal.");
        }
        return capture;
      });
    }
  }

  get(index: number): NodeCapture | undefined {
    return this.captures.at(index);
  }

  take(index: number): NodeCapture | undefined {
    const result = this.get(index);
    if (result !== undefined) this.remove(index);
    return result;
  }

  set(index: number, value: NodeInput): void {
    if (this.editItems()[index] === undefined) {
      throw new RangeError(`Array element index ${index} does not exist.`);
    }
    this.editItems()[index] = value;
    this.queueEdit();
  }

  append(value: NodeInput): void {
    this.editItems().push(value);
    this.queueEdit();
  }

  remove(index: number): void {
    if (index < 0 || index >= this.editItems().length) return;
    this.editItems().splice(index, 1);
    this.queueEdit();
  }

  replaceAll(values: readonly NodeInput[]): void {
    this.pendingItems = [...values];
    this.queueEdit();
  }

  private editItems(): NodeInput[] {
    this.pendingItems ??= [...this.captures] as NodeInput[];
    return this.pendingItems;
  }

  private queueEdit(): void {
    const range = nodeRange(this.adapter, this.sourceIndex, this.owner);
    if (range === undefined) throw new TypeError("Array has no source range.");
    const text = this.sourceIndex.text(range);
    const open = text.indexOf("[");
    const close = text.lastIndexOf("]");
    if (open < 0 || close < open) throw new TypeError("Array has no editable element range.");
    const replacement = this.editItems().map(nodeInputSource).join(", ");
    const patchRange = { start: range.start + open + 1, end: range.start + close };
    const session = getCurrentEditSession();
    const existing = session.commands.find(
      (command) =>
        command.kind === "source.replace" &&
        command.range.start === patchRange.start &&
        command.range.end === patchRange.end,
    );
    if (existing?.kind === "source.replace") {
      existing.replacement = replacement;
    } else {
      session.addCommand({
        kind: "source.replace",
        range: patchRange,
        replacement,
      });
    }
  }
}

function isListCarrier(
  value: NodeCapture | (NodeListCapture & ListCarrier),
): value is NodeListCapture & ListCarrier {
  return "items" in value && Array.isArray(value.items);
}
