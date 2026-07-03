import { getCaptureRuntime, type AstAdapter, type SourceIndex } from "@comorph/ast";
import { getCurrentEditSession } from "@comorph/edit";
import type { NodeCapture, NodeInput } from "@comorph/types";
import { nodeInputSource, nodeRange } from "./call.js";

export interface JsxChildrenEditor {
  get(index: number): NodeCapture | undefined;
  take(index: number): NodeCapture | undefined;
  set(index: number, value: NodeInput): void;
  append(value: NodeInput): void;
  remove(index: number): void;
}

export function jsxChildren(input: NodeCapture): JsxChildrenEditor {
  return new JsxChildrenEditorImpl(input);
}

class JsxChildrenEditorImpl implements JsxChildrenEditor {
  private readonly adapter: AstAdapter;
  private readonly sourceIndex: SourceIndex;
  private readonly nodes: readonly unknown[];
  private readonly captures: readonly NodeCapture[];

  constructor(private readonly input: NodeCapture) {
    const runtime = getCaptureRuntime(input);
    if (runtime === undefined || runtime.adapter.isJsxElement?.(input.raw()) !== true) {
      throw new TypeError("jsxChildren() requires a JSXElement node.");
    }
    this.adapter = runtime.adapter;
    this.sourceIndex = runtime.sourceIndex;
    this.nodes = this.adapter.jsxChildren?.(input.raw()) ?? [];
    const children = input.children();
    this.captures = this.nodes.map((node) => {
      const capture = children.find((child) => child.raw() === node);
      if (capture === undefined) {
        throw new TypeError("JSX child is missing from node traversal.");
      }
      return capture;
    });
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
    const target = this.get(index);
    if (target === undefined) {
      throw new RangeError(`JSX child index ${index} does not exist.`);
    }
    target.replaceWith(value);
  }

  append(value: NodeInput): void {
    const closing = this.adapter.jsxClosingElement?.(this.input.raw());
    const range =
      closing === undefined ? undefined : nodeRange(this.adapter, this.sourceIndex, closing);
    if (range === undefined) {
      throw new TypeError("Self-closing JSX elements cannot receive children.");
    }
    getCurrentEditSession().addCommand({
      kind: "source.replace",
      range: { start: range.start, end: range.start },
      replacement: nodeInputSource(value),
    });
  }

  remove(index: number): void {
    const target = this.get(index);
    if (target === undefined) return;
    target.remove();
  }
}
