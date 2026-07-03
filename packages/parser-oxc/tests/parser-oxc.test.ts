import { createParentMap, createSourceIndex } from "@comorph/ast";
import { createOxcParser } from "@comorph/parser-oxc";
import { describe, expect, it } from "vitest";

describe("OXC parser adapter", () => {
  it("parses TypeScript and traverses ESTree nodes", () => {
    const parser = createOxcParser();
    const result = parser.parse({
      path: "config.ts",
      source: "const config: object = { enabled: true };",
      syntax: "ts",
    });
    expect(result.diagnostics).toEqual([]);
    const kinds = [...walk(result.file.ast, parser.ast)].map((node) => parser.ast.kind(node));
    expect(kinds).toMatchInlineSnapshot(`
      [
        "Program",
        "VariableDeclaration",
        "VariableDeclarator",
        "Identifier",
        "TSTypeAnnotation",
        "TSObjectKeyword",
        "ObjectExpression",
        "Property",
        "Identifier",
        "Literal",
      ]
    `);
  });

  it("returns spans that map correctly after non-ASCII text", () => {
    const parser = createOxcParser();
    const source = 'const label = "한😀";\nconst target = 1;';
    const result = parser.parse({
      path: "unicode.ts",
      source,
      syntax: "ts",
    });
    const target = [...walk(result.file.ast, parser.ast)].find(
      (node) => parser.ast.isIdentifier(node) && parser.ast.identifierName(node) === "target",
    );
    expect(target).toBeDefined();
    const span = target === undefined ? undefined : parser.ast.span(target);
    expect(span).toBeDefined();
    const index = createSourceIndex(source);
    expect(index.text(index.toPatchRange(span!))).toBe("target");
  });

  it("reports syntax errors", () => {
    const result = createOxcParser().parse({
      path: "broken.ts",
      source: "const = ;",
      syntax: "ts",
    });
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "engine.parse-error",
          "confidence": "unsafe",
          "file": "broken.ts",
          "message": "Unexpected token",
          "severity": "failed",
        },
      ]
    `);
  });

  it("builds parser-independent parent and child indexes", () => {
    const parser = createOxcParser();
    const result = parser.parse({
      path: "parents.ts",
      source: "call({ value: 1 });",
      syntax: "ts",
    });
    const nodes = [...walk(result.file.ast, parser.ast)];
    const property = nodes.find((node) => parser.ast.isProperty(node))!;
    const value = parser.ast.propertyValue(property)!;
    const parents = createParentMap(result.file.ast, parser.ast);
    expect(parents.parentOf(value)).toBe(property);
    expect(parents.childrenOf(property)).toContain(value);
    expect(parents.parentOf(result.file.ast)).toBeUndefined();
  });
});

function* walk<RawNode>(
  root: RawNode,
  adapter: { children(node: RawNode): Iterable<RawNode> },
): Iterable<RawNode> {
  yield root;
  for (const child of adapter.children(root)) yield* walk(child, adapter);
}
