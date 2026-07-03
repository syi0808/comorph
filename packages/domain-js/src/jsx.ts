import { getCaptureRuntime, type SourceIndex } from "@comorph/ast";
import {
  getCurrentEditSession,
  ReviewEditSignal,
  SkipEditSignal,
  type ReplaceSourceCommand,
} from "@comorph/edit";
import type { AstAdapter } from "@comorph/ast";
import type {
  Diagnostic,
  DomainValue,
  JsxPropsCapture,
  NodeInput,
  PatchRange,
  SourceFile,
  TemplateNode,
} from "@comorph/types";

interface ListRuntimeCarrier {
  node: unknown;
  file: SourceFile;
}

export interface JsxValue extends TemplateNode {
  mapString(mapping: Readonly<Record<string, string>>): TemplateNode;
}

export type JsxPropResult =
  | {
      kind: "value";
      value: JsxValue;
      valueOrSkip(): JsxValue;
    }
  | {
      kind: "missing" | "dynamic" | "ambiguous" | "spread";
      valueOrSkip(): never;
      valueOrReview(): never;
    };

export interface JsxPropsEditor {
  get(name: string): JsxPropResult;
  take(name: string): JsxPropResult;
  set(name: string, value: NodeInput): void;
  remove(name: string): void;
  has(name: string): boolean;
}

export function jsxProps(input: JsxPropsCapture): JsxPropsEditor {
  return new JsxPropsEditorImpl(input as JsxPropsCapture & ListRuntimeCarrier);
}

class JsxPropsEditorImpl implements JsxPropsEditor {
  private readonly adapter: AstAdapter;
  private readonly sourceIndex: SourceIndex;

  constructor(private readonly input: JsxPropsCapture & ListRuntimeCarrier) {
    const runtime = getCaptureRuntime(input);
    if (runtime === undefined) {
      throw new TypeError("jsxProps() requires a runtime props capture.");
    }
    this.adapter = runtime.adapter;
    this.sourceIndex = runtime.sourceIndex;
    if (this.adapter.isJsxOpeningElement?.(input.node) !== true) {
      throw new TypeError("jsxProps() requires a JSX opening element capture.");
    }
  }

  get(name: string): JsxPropResult {
    return this.resolve(name, false);
  }

  take(name: string): JsxPropResult {
    return this.resolve(name, true);
  }

  set(name: string, value: NodeInput): void {
    assertJsxName(name);
    const resolution = inspectProps(this.adapter, this.input.node, name);
    if (resolution.kind === "found") {
      throw review("jsx.target-exists", `JSX prop "${name}" already exists.`);
    }
    if (resolution.kind !== "missing") throw propFailure(resolution.kind, name);

    const ownerRange = nodeRange(this.adapter, this.sourceIndex, this.input.node);
    if (ownerRange === undefined) throw missingSpan(name);
    const ownerText = this.sourceIndex.text(ownerRange);
    const selfClosing = ownerText.trimEnd().endsWith("/>");
    const closingIndex = ownerText.lastIndexOf(selfClosing ? "/>" : ">");
    if (closingIndex < 0) throw missingSpan(name);
    let insertionIndex = closingIndex;
    while (
      insertionIndex > 0 &&
      (ownerText[insertionIndex - 1] === " " || ownerText[insertionIndex - 1] === "\t")
    ) {
      insertionIndex -= 1;
    }
    const session = getCurrentEditSession();
    const range = {
      start: ownerRange.start + insertionIndex,
      end: ownerRange.start + closingIndex,
    };
    const existing = session.commands.find(
      (command): command is ReplaceSourceCommand =>
        command.kind === "source.replace" &&
        command.range.start === range.start &&
        command.range.end === range.end,
    );
    const property = formatJsxProp(name, value);
    const trailingSpace = selfClosing ? " " : "";
    if (existing !== undefined) {
      existing.replacement = `${existing.replacement.trimEnd()} ${property}${trailingSpace}`;
      return;
    }
    session.addCommand({
      kind: "source.replace",
      range,
      replacement: ` ${property}${trailingSpace}`,
    });
  }

  remove(name: string): void {
    const resolution = inspectProps(this.adapter, this.input.node, name);
    if (resolution.kind === "missing") return;
    if (resolution.kind !== "found") throw propFailure(resolution.kind, name);
    this.recordRemoval(resolution.attribute, name);
  }

  has(name: string): boolean {
    return inspectProps(this.adapter, this.input.node, name).kind === "found";
  }

  private resolve(name: string, take: boolean): JsxPropResult {
    const resolution = inspectProps(this.adapter, this.input.node, name);
    if (resolution.kind !== "found") return failureResult(resolution.kind, name);

    const sourceValue = jsxValue(this.adapter, this.sourceIndex, resolution.attribute);
    if (sourceValue === undefined) return failureResult("dynamic", name);
    if (take) this.recordRemoval(resolution.attribute, name);
    return {
      kind: "value",
      value: sourceValue,
      valueOrSkip: () => sourceValue,
    };
  }

  private recordRemoval(attribute: unknown, name: string): void {
    const range = nodeRange(this.adapter, this.sourceIndex, attribute);
    if (range === undefined) throw missingSpan(name);
    let start = range.start;
    const source = this.input.file.source;
    while (start > 0 && (source[start - 1] === " " || source[start - 1] === "\t")) {
      start -= 1;
    }
    getCurrentEditSession().addCommand({
      kind: "source.replace",
      range: { start, end: range.end },
      replacement: "",
    });
  }
}

type PropResolution =
  | { kind: "found"; attribute: unknown }
  | { kind: "missing" | "ambiguous" | "spread" };

function inspectProps(adapter: AstAdapter, owner: unknown, name: string): PropResolution {
  const attributes = adapter.jsxAttributes?.(owner) ?? [];
  if (attributes.some((item) => adapter.isJsxSpreadAttribute?.(item) === true)) {
    return { kind: "spread" };
  }
  const matches = attributes.filter((item) => adapter.jsxAttributeName?.(item) === name);
  if (matches.length > 1) return { kind: "ambiguous" };
  const attribute = matches[0];
  return attribute === undefined ? { kind: "missing" } : { kind: "found", attribute };
}

function jsxValue(
  adapter: AstAdapter,
  sourceIndex: SourceIndex,
  attribute: unknown,
): JsxValue | undefined {
  const rawValue = adapter.jsxAttributeValue?.(attribute);
  if (rawValue === undefined) return createJsxValue("true", true);

  const literal = adapter.literalValue(rawValue);
  if (typeof literal === "string" || typeof literal === "number" || typeof literal === "boolean") {
    return createJsxValue(
      typeof literal === "string" ? JSON.stringify(literal) : String(literal),
      literal,
    );
  }

  const expression = adapter.jsxAttributeExpression?.(rawValue);
  if (expression === undefined) return undefined;
  const expressionValue = adapter.literalValue(expression);
  if (
    typeof expressionValue !== "string" &&
    typeof expressionValue !== "number" &&
    typeof expressionValue !== "boolean"
  ) {
    return undefined;
  }
  const range = nodeRange(adapter, sourceIndex, expression);
  return range === undefined ? undefined : createJsxValue(sourceIndex.text(range), expressionValue);
}

function createJsxValue(source: string, primitive: string | number | boolean): JsxValue {
  return {
    source,
    nodeInputBrand: "template",
    mapString(mapping) {
      if (typeof primitive !== "string") {
        throw review("jsx.dynamic", "Only string JSX values can be mapped with mapString().");
      }
      const mapped = mapping[primitive];
      if (mapped === undefined) {
        throw review("jsx.dynamic", `No JSX value mapping exists for "${primitive}".`);
      }
      return { source: JSON.stringify(mapped), nodeInputBrand: "template" };
    },
  };
}

function failureResult(
  kind: "missing" | "dynamic" | "ambiguous" | "spread",
  name: string,
): JsxPropResult {
  return {
    kind,
    valueOrSkip(): never {
      if (kind === "missing") {
        throw new SkipEditSignal(
          diagnostic("jsx.missing", `JSX prop "${name}" is missing.`, "skipped"),
        );
      }
      throw propFailure(kind, name);
    },
    valueOrReview(): never {
      throw propFailure(kind, name);
    },
  };
}

function propFailure(
  kind: "missing" | "dynamic" | "ambiguous" | "spread",
  name: string,
): ReviewEditSignal {
  return review(`jsx.${kind}`, `JSX prop "${name}" is ${kind} and cannot be edited safely.`);
}

function formatJsxProp(name: string, value: NodeInput): string {
  const source = nodeInputSource(value);
  if (source === "true") return name;
  if (/^(['"]).*\1$/s.test(source)) return `${name}=${source}`;
  return `${name}={${source}}`;
}

function nodeInputSource(value: NodeInput): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if ("nodeInputBrand" in value && value.nodeInputBrand === "template") {
    return value.source;
  }
  if ("valueForAssignment" in value) {
    return nodeInputSource((value as DomainValue).valueForAssignment() as NodeInput);
  }
  return (value as import("@comorph/types").NodeCapture).text();
}

function nodeRange(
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

function assertJsxName(name: string): void {
  if (!/^[$_\p{ID_Start}][$_\u200C\u200D\p{ID_Continue}-]*$/u.test(name)) {
    throw new TypeError(`Invalid JSX prop name: ${name}`);
  }
}

function missingSpan(name: string): ReviewEditSignal {
  return review("patch.missing-span", `JSX prop "${name}" has no safe source range.`);
}

function review(code: Diagnostic["code"], message: string): ReviewEditSignal {
  return new ReviewEditSignal(diagnostic(code, message, "review"));
}

function diagnostic(
  code: Diagnostic["code"],
  message: string,
  severity: Diagnostic["severity"],
): Diagnostic {
  return {
    code,
    severity,
    message,
    confidence: severity === "skipped" ? "safe" : "needs-review",
  };
}
