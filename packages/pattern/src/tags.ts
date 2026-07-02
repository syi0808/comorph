import type {
  Capture,
  CaptureMap,
  Pattern,
  PatternKind,
  PatternPart
} from "@comorph/types";
import { assertUniqueCaptureNames } from "./duplicate.js";

type UnionToIntersection<Union> =
  (Union extends unknown ? (argument: Union) => void : never) extends (
    argument: infer Intersection,
  ) => void
    ? Intersection
    : never;

type CapturesOfPart<Part> =
  Part extends Capture<infer Name, infer Value, infer Inner>
    ? { [Key in Name]: Value } & Inner
    : Record<never, never>;

type InferredCaptures<Parts extends readonly unknown[]> =
  Parts[number] extends never
    ? Record<never, never>
    : UnionToIntersection<CapturesOfPart<Parts[number]>>;

type InferCaptures<Parts extends readonly unknown[]> =
  InferredCaptures<Parts> extends infer Captures extends CaptureMap
    ? Captures
    : never;

function createPattern<Parts extends readonly PatternPart[]>(
  patternKind: PatternKind,
  strings: TemplateStringsArray,
  parts: Parts,
): Pattern<InferCaptures<Parts>> {
  const captureNames = collectCaptureNames(parts);
  assertUniqueCaptureNames(captureNames);

  return {
    kind: "pattern",
    patternKind,
    source: composePatternSource(strings),
    captures: {} as InferCaptures<Parts>,
    captureNames,
    compiled: {
      strings: [...strings],
      parts
    }
  };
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
): Pattern<InferCaptures<Parts>> {
  return createPattern("call", strings, parts);
}

export function expr<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>> {
  return createPattern("expr", strings, parts);
}

export function stmt<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>> {
  return createPattern("stmt", strings, parts);
}

export function objectExpr<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>> {
  return createPattern("objectExpr", strings, parts);
}
