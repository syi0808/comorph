import { getCaptureRuntime, type AstAdapter, type SourceIndex } from "@comorph/ast";
import { getCurrentEditSession, ReviewEditSignal } from "@comorph/edit";
import type { Diagnostic, NodeCapture, NodeInput } from "@comorph/types";
import { listRemovalRange, nodeInputSource, nodeRange } from "./call.js";

export interface FunctionParamsEditor {
  get(index: number): NodeCapture | undefined;
  append(value: NodeInput): void;
  remove(index: number): void;
}

export interface FunctionBodyEditor {
  prepend(value: NodeInput): void;
}

export interface FunctionEditor {
  params(): FunctionParamsEditor;
  body(): FunctionBodyEditor;
  rename(name: string): void;
  isAsync(): boolean;
  isGenerator(): boolean;
}

export function func(input: NodeCapture): FunctionEditor {
  return new FunctionEditorImpl(input);
}

class FunctionEditorImpl implements FunctionEditor {
  private readonly adapter: AstAdapter;
  private readonly sourceIndex: SourceIndex;

  constructor(private readonly input: NodeCapture) {
    const runtime = getCaptureRuntime(input);
    if (runtime === undefined || runtime.adapter.isFunction?.(input.raw()) !== true) {
      throw new TypeError("func() requires a runtime function node.");
    }
    this.adapter = runtime.adapter;
    this.sourceIndex = runtime.sourceIndex;
  }

  params(): FunctionParamsEditor {
    return new FunctionParamsEditorImpl(this.input, this.adapter, this.sourceIndex);
  }

  body(): FunctionBodyEditor {
    return new FunctionBodyEditorImpl(this.input, this.adapter, this.sourceIndex);
  }

  rename(name: string): void {
    assertIdentifier(name);
    const id = this.adapter.functionId?.(this.input.raw());
    if (id === undefined) {
      throw review("node.unnamed-function", "Anonymous functions cannot be renamed.");
    }
    const range = nodeRange(this.adapter, this.sourceIndex, id);
    if (range === undefined) {
      throw review("patch.missing-span", "Function name has no safe source range.");
    }
    getCurrentEditSession().addCommand({
      kind: "source.replace",
      range,
      replacement: name,
    });
  }

  isAsync(): boolean {
    return this.adapter.functionAsync?.(this.input.raw()) === true;
  }

  isGenerator(): boolean {
    return this.adapter.functionGenerator?.(this.input.raw()) === true;
  }
}

class FunctionParamsEditorImpl implements FunctionParamsEditor {
  private readonly nodes: readonly unknown[];
  private readonly captures: readonly NodeCapture[];

  constructor(
    private readonly input: NodeCapture,
    private readonly adapter: AstAdapter,
    private readonly sourceIndex: SourceIndex,
  ) {
    this.nodes = adapter.functionParams?.(input.raw()) ?? [];
    const children = input.children();
    this.captures = this.nodes.map((node) => {
      const capture = children.find((child) => child.raw() === node);
      if (capture === undefined) {
        throw new TypeError("Function parameter is missing from node traversal.");
      }
      return capture;
    });
  }

  get(index: number): NodeCapture | undefined {
    return this.captures.at(index);
  }

  append(value: NodeInput): void {
    const functionRange = nodeRange(this.adapter, this.sourceIndex, this.input.raw());
    if (functionRange === undefined) throw missingSpan("function");
    const text = this.sourceIndex.text(functionRange);
    const body = this.adapter.functionBody?.(this.input.raw());
    const bodyRange =
      body === undefined ? undefined : nodeRange(this.adapter, this.sourceIndex, body);
    const headerEnd = bodyRange === undefined ? text.length : bodyRange.start - functionRange.start;
    const close = text.lastIndexOf(")", headerEnd);
    if (close < 0) {
      throw review(
        "node.unsupported-function-params",
        "Appending to an unparenthesized arrow parameter is not supported.",
      );
    }
    const separator = this.nodes.length === 0 ? "" : ", ";
    getCurrentEditSession().addCommand({
      kind: "source.replace",
      range: {
        start: functionRange.start + close,
        end: functionRange.start + close,
      },
      replacement: `${separator}${nodeInputSource(value)}`,
    });
  }

  remove(index: number): void {
    const range = listRemovalRange(this.adapter, this.sourceIndex, this.nodes, index);
    if (range === undefined) {
      if (index < 0 || index >= this.nodes.length) return;
      throw missingSpan(`parameter ${index}`);
    }
    getCurrentEditSession().addCommand({
      kind: "source.replace",
      range,
      replacement: "",
    });
  }
}

class FunctionBodyEditorImpl implements FunctionBodyEditor {
  constructor(
    private readonly input: NodeCapture,
    private readonly adapter: AstAdapter,
    private readonly sourceIndex: SourceIndex,
  ) {}

  prepend(value: NodeInput): void {
    const body = this.adapter.functionBody?.(this.input.raw());
    if (body === undefined || this.adapter.kind(body) !== "BlockStatement") {
      throw review(
        "node.unsupported-function-body",
        "Only block function bodies support prepend().",
      );
    }
    const range = nodeRange(this.adapter, this.sourceIndex, body);
    if (range === undefined) throw missingSpan("function body");
    const bodyText = this.sourceIndex.text(range);
    const open = bodyText.indexOf("{");
    if (open < 0) throw missingSpan("function body");
    const indent = lineIndent(this.input.file.source, range.start);
    getCurrentEditSession().addCommand({
      kind: "source.replace",
      range: {
        start: range.start + open + 1,
        end: range.start + open + 1,
      },
      replacement: `\n${indent}  ${nodeInputSource(value)}\n${indent}`,
    });
  }
}

function lineIndent(source: string, offset: number): string {
  const lineStart = source.lastIndexOf("\n", Math.max(0, offset - 1)) + 1;
  return /^[ \t]*/.exec(source.slice(lineStart, offset))?.[0] ?? "";
}

function assertIdentifier(value: string): void {
  if (!/^[$_\p{ID_Start}][$_\u200C\u200D\p{ID_Continue}]*$/u.test(value)) {
    throw new TypeError(`Invalid JavaScript identifier: ${value}`);
  }
}

function missingSpan(target: string): ReviewEditSignal {
  return review("patch.missing-span", `${target} has no safe source range.`);
}

function review(code: Diagnostic["code"], message: string): ReviewEditSignal {
  return new ReviewEditSignal({
    code,
    severity: "review",
    message,
    confidence: "needs-review",
  });
}
