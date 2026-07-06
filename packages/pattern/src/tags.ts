import type {
  Capture,
  CaptureMap,
  NodeInput,
  ObjectPropertyCapture,
  Pattern,
  PatternKind,
  PatternPart,
} from "@comorph/types";
import { assertUniqueCaptureNames } from "./duplicate.js";

type UnionToIntersection<Union> = (
  Union extends unknown ? (argument: Union) => void : never
) extends (argument: infer Intersection) => void
  ? Intersection
  : never;

type CapturesOfPart<Part> =
  Part extends Capture<infer Name, infer Value, infer Inner>
    ? { [Key in Name]: Value } & Inner
    : Record<never, never>;

type InferredCaptures<Parts extends readonly unknown[]> = Parts[number] extends never
  ? Record<never, never>
  : UnionToIntersection<CapturesOfPart<Parts[number]>>;

type InferCaptures<Parts extends readonly unknown[]> =
  InferredCaptures<Parts> extends infer Captures extends CaptureMap ? Captures : never;

function createPattern<Parts extends readonly PatternPart[]>(
  patternKind: PatternKind,
  strings: TemplateStringsArray,
  parts: Parts,
): Pattern<InferCaptures<Parts>> {
  const captureNames = collectCaptureNames(parts);
  assertUniqueCaptureNames(captureNames);

  return {
    kind: "pattern",
    nodeInputBrand: "template",
    patternKind,
    source: composePatternSource(strings),
    captures: {} as InferCaptures<Parts>,
    captureNames,
    compiled: {
      strings: [...strings],
      parts,
    },
  };
}

function createTemplate(
  strings: TemplateStringsArray,
  parts: readonly NodeInput[],
): import("@comorph/types").TemplateNode {
  let source = "";
  for (let index = 0; index < strings.length; index += 1) {
    source += strings[index];
    const part = parts[index];
    if (part !== undefined) source += serializeTemplatePart(part);
  }
  return { source, nodeInputBrand: "template" };
}

function serializeTemplatePart(part: NodeInput): string {
  if (part === null) return "null";
  if (typeof part === "string") return JSON.stringify(part);
  if (typeof part === "number" || typeof part === "boolean") return String(part);
  if ("nodeInputBrand" in part && part.nodeInputBrand === "template") {
    return part.source;
  }
  if ("valueForAssignment" in part) {
    return serializeTemplatePart(part.valueForAssignment() as NodeInput);
  }
  return (part as import("@comorph/types").NodeCapture).text();
}

function isPatternParts(
  parts: readonly (PatternPart | NodeInput)[],
): parts is readonly PatternPart[] {
  return parts.every(
    (part) =>
      typeof part === "object" &&
      part !== null &&
      "kind" in part &&
      typeof part.kind === "string" &&
      part.kind === "capture",
  );
}

function tagged(
  kind: PatternKind,
  strings: TemplateStringsArray,
  parts: readonly (PatternPart | NodeInput)[],
): Pattern | import("@comorph/types").TemplateNode {
  return isPatternParts(parts)
    ? createPattern(kind, strings, parts)
    : createTemplate(strings, parts as readonly NodeInput[]);
}

function collectCaptureNames(parts: readonly PatternPart[]): string[] {
  const names: string[] = [];
  for (const part of parts) {
    if (part.kind !== "capture") continue;
    const item = part as Capture<string, unknown, CaptureMap>;
    names.push(item.name);
    if (item.innerPattern) names.push(...item.innerPattern.captureNames);
  }
  return names;
}

function composePatternSource(strings: TemplateStringsArray): string {
  let source = "";
  for (let index = 0; index < strings.length; index += 1) {
    source += strings[index];
    if (index < strings.length - 1) {
      source += `__COMORPH_CAPTURE_${index}__`;
    }
  }
  return source;
}

export function call<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>>;
export function call(
  strings: TemplateStringsArray,
  ...parts: readonly NodeInput[]
): import("@comorph/types").TemplateNode;
export function call(
  strings: TemplateStringsArray,
  ...parts: readonly (PatternPart | NodeInput)[]
): Pattern | import("@comorph/types").TemplateNode {
  return tagged("call", strings, parts);
}

export function expr<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>>;
export function expr(
  strings: TemplateStringsArray,
  ...parts: readonly NodeInput[]
): import("@comorph/types").TemplateNode;
export function expr(
  strings: TemplateStringsArray,
  ...parts: readonly (PatternPart | NodeInput)[]
): Pattern | import("@comorph/types").TemplateNode {
  return tagged("expr", strings, parts);
}

export function stmt<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>>;
export function stmt(
  strings: TemplateStringsArray,
  ...parts: readonly NodeInput[]
): import("@comorph/types").TemplateNode;
export function stmt(
  strings: TemplateStringsArray,
  ...parts: readonly (PatternPart | NodeInput)[]
): Pattern | import("@comorph/types").TemplateNode {
  return tagged("stmt", strings, parts);
}

export function decl<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>>;
export function decl(
  strings: TemplateStringsArray,
  ...parts: readonly NodeInput[]
): import("@comorph/types").TemplateNode;
export function decl(
  strings: TemplateStringsArray,
  ...parts: readonly (PatternPart | NodeInput)[]
): Pattern | import("@comorph/types").TemplateNode {
  return tagged("decl", strings, parts);
}

export function objectExpr<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>>;
export function objectExpr(
  strings: TemplateStringsArray,
  ...parts: readonly NodeInput[]
): import("@comorph/types").TemplateNode;
export function objectExpr(
  strings: TemplateStringsArray,
  ...parts: readonly (PatternPart | NodeInput)[]
): Pattern | import("@comorph/types").TemplateNode {
  return tagged("objectExpr", strings, parts);
}

export function objectProperty<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts> & { property: ObjectPropertyCapture }>;
export function objectProperty(
  strings: TemplateStringsArray,
  ...parts: readonly NodeInput[]
): import("@comorph/types").TemplateNode;
export function objectProperty(
  strings: TemplateStringsArray,
  ...parts: readonly (PatternPart | NodeInput)[]
): Pattern | import("@comorph/types").TemplateNode {
  return tagged("objectProperty", strings, parts);
}

export function arrayExpr<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>>;
export function arrayExpr(
  strings: TemplateStringsArray,
  ...parts: readonly NodeInput[]
): import("@comorph/types").TemplateNode;
export function arrayExpr(
  strings: TemplateStringsArray,
  ...parts: readonly (PatternPart | NodeInput)[]
): Pattern | import("@comorph/types").TemplateNode {
  return tagged("arrayExpr", strings, parts);
}

export function jsx<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>>;
export function jsx(
  strings: TemplateStringsArray,
  ...parts: readonly NodeInput[]
): import("@comorph/types").TemplateNode;
export function jsx(
  strings: TemplateStringsArray,
  ...parts: readonly (PatternPart | NodeInput)[]
): Pattern | import("@comorph/types").TemplateNode {
  return tagged("jsx", strings, parts);
}

function jsxElement<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>>;
function jsxElement(
  strings: TemplateStringsArray,
  ...parts: readonly NodeInput[]
): import("@comorph/types").TemplateNode;
function jsxElement(
  strings: TemplateStringsArray,
  ...parts: readonly (PatternPart | NodeInput)[]
): Pattern | import("@comorph/types").TemplateNode {
  const last = strings.at(-1) ?? "";
  const normalized = Object.assign([...strings], {
    raw: [...strings.raw],
  }) as string[] & { raw: string[] };
  normalized[normalized.length - 1] = last.replace(/>\s*$/u, " />");
  return tagged("jsxElement", normalized as unknown as TemplateStringsArray, parts);
}

export namespace jsx {
  export const element = jsxElement;
}

export function importDecl<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>>;
export function importDecl(
  strings: TemplateStringsArray,
  ...parts: readonly NodeInput[]
): import("@comorph/types").TemplateNode;
export function importDecl(
  strings: TemplateStringsArray,
  ...parts: readonly (PatternPart | NodeInput)[]
): Pattern | import("@comorph/types").TemplateNode {
  return tagged("importDecl", strings, parts);
}

export function exportDecl<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>>;
export function exportDecl(
  strings: TemplateStringsArray,
  ...parts: readonly NodeInput[]
): import("@comorph/types").TemplateNode;
export function exportDecl(
  strings: TemplateStringsArray,
  ...parts: readonly (PatternPart | NodeInput)[]
): Pattern | import("@comorph/types").TemplateNode {
  return tagged("exportDecl", strings, parts);
}
