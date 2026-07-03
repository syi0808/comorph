import { createSourceIndex, type AstAdapter } from "@comorph/ast";
import { RuntimeExpressionCapture } from "@comorph/engine";
import type { ExpressionCapture, Span } from "@comorph/types";
import { describe, expect, it } from "vitest";

interface TestNode {
  span?: Span;
}

const adapter = {
  kind() {
    return "Identifier";
  },
  span(node: TestNode) {
    return node.span;
  },
  children() {
    return [];
  },
  isIdentifier() {
    return true;
  },
  identifierName() {
    return "value";
  },
  isLiteral() {
    return false;
  },
} as unknown as AstAdapter<TestNode>;

describe("RuntimeExpressionCapture", () => {
  it("compares source text using each capture's runtime", () => {
    const leftNode = {
      span: { start: 0, end: 5, unit: "utf16-code-unit" as const },
    };
    const rightNode = {
      span: { start: 7, end: 12, unit: "utf16-code-unit" as const },
    };
    const left = new RuntimeExpressionCapture(
      leftNode,
      { path: "left.ts", source: "value", ast: leftNode },
      { adapter, sourceIndex: createSourceIndex("value") },
    );
    const right = new RuntimeExpressionCapture(
      rightNode,
      { path: "right.ts", source: "const xvalue", ast: rightNode },
      { adapter, sourceIndex: createSourceIndex("const xvalue") },
    );

    expect(left.structurallyEquals(right)).toBe(true);
  });

  it("does not compare a spanned capture without runtime metadata", () => {
    const node = {
      span: { start: 0, end: 5, unit: "utf16-code-unit" as const },
    };
    const capture = new RuntimeExpressionCapture(
      node,
      { path: "input.ts", source: "value", ast: node },
      { adapter, sourceIndex: createSourceIndex("value") },
    );
    const withoutRuntime = {
      node,
      file: { path: "input.ts", source: "value", ast: node },
      raw: () => node,
      span: () => node.span,
      expression: () => node,
      replaceWith: () => {},
      structurallyEquals: () => false,
    } as unknown as ExpressionCapture<TestNode>;

    expect(capture.structurallyEquals(withoutRuntime)).toBe(false);
  });
});
