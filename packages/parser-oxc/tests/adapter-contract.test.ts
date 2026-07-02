import { createOxcParser, oxcAstAdapter, type OxcNode } from "@comorph/parser-oxc";
import { describe, expect, it } from "vitest";

describe("OXC AstAdapter contract", () => {
  const source = `import defaultValue, { named as local } from "pkg";
import * as namespace from "other";
const key = "computed";
const shorthand = 1;
const object = {
  plain: 1,
  "quoted": "text",
  [key]: true,
  shorthand,
  ...base,
};
consume(object.plain, object["quoted"], null, false);
`;
  const parser = createOxcParser();
  const parsed = parser.parse({ path: "input.ts", source, syntax: "ts" });
  const nodes = [...walk(parsed.file.ast)];

  it("adapts identifiers, literals, calls, and member expressions", () => {
    const identifier = node("Identifier", (item) => item.name === "consume");
    const stringLiteral = nodes.find(
      (item) => oxcAstAdapter.literalValue(item) === "text",
    )!;
    const call = node("CallExpression");
    const members = nodes.filter((item) => item.type === "MemberExpression");

    expect(oxcAstAdapter.isIdentifier(identifier)).toBe(true);
    expect(oxcAstAdapter.identifierName(identifier)).toBe("consume");
    expect(oxcAstAdapter.identifierName(call)).toBeUndefined();
    expect(oxcAstAdapter.isLiteral(stringLiteral)).toBe(true);
    expect(oxcAstAdapter.isStringLiteral(stringLiteral)).toBe(true);
    expect(oxcAstAdapter.stringLiteralValue(stringLiteral)).toBe("text");
    expect(oxcAstAdapter.literalValue(call)).toBeUndefined();
    expect(oxcAstAdapter.isCallExpression(call)).toBe(true);
    expect(oxcAstAdapter.callCallee(call)?.type).toBe("Identifier");
    expect(oxcAstAdapter.callArguments(call)).toHaveLength(4);
    expect(oxcAstAdapter.callArguments(identifier)).toEqual([]);
    expect(oxcAstAdapter.isMemberExpression(members[0]!)).toBe(true);
    expect(oxcAstAdapter.memberObject(members[0]!)?.type).toBe("Identifier");
    expect(oxcAstAdapter.memberProperty(members[0]!)?.type).toBe("Identifier");
    expect(oxcAstAdapter.memberComputed(members[0]!)).toBe(false);
    expect(oxcAstAdapter.memberComputed(members[1]!)).toBe(true);
  });

  it("normalizes object properties and spreads", () => {
    const object = node("ObjectExpression");
    const members = oxcAstAdapter.objectMembers(object);
    expect(members.map((member) => member.kind)).toEqual([
      "property",
      "property",
      "property",
      "property",
      "spread"
    ]);
    const computed = members[2]!;
    const shorthand = members[3]!;
    const spread = members[4]!;
    expect(
      computed.kind === "property" && oxcAstAdapter.propertyComputed(computed.node),
    ).toBe(true);
    expect(
      shorthand.kind === "property" &&
        oxcAstAdapter.propertyShorthand(shorthand.node),
    ).toBe(true);
    expect(
      shorthand.kind === "property" &&
        oxcAstAdapter.propertyKey(shorthand.node)?.type,
    ).toBe("Identifier");
    expect(
      shorthand.kind === "property" &&
        oxcAstAdapter.propertyValue(shorthand.node)?.type,
    ).toBe("Identifier");
    expect(spread.kind === "spread" && oxcAstAdapter.isSpreadElement(spread.node)).toBe(
      true,
    );
    expect(
      spread.kind === "spread" && oxcAstAdapter.spreadArgument(spread.node)?.type,
    ).toBe("Identifier");
    expect(oxcAstAdapter.objectMembers(parsed.file.ast)).toEqual([]);
  });

  it("normalizes import declarations and specifiers", () => {
    const imports = nodes.filter((item) => item.type === "ImportDeclaration");
    expect(imports.map((item) => oxcAstAdapter.importSource(item))).toEqual([
      "pkg",
      "other"
    ]);
    const specifiers = imports.flatMap((item) =>
      [...oxcAstAdapter.importSpecifiers(item)],
    );
    expect(specifiers.map((item) => oxcAstAdapter.importSpecifierKind?.(item))).toEqual([
      "default",
      "named",
      "namespace"
    ]);
    expect(
      specifiers.map((item) => oxcAstAdapter.importSpecifierLocalName?.(item)),
    ).toEqual(["defaultValue", "local", "namespace"]);
    expect(oxcAstAdapter.importSpecifierImportedName?.(specifiers[1]!)).toBe(
      "named",
    );
    expect(oxcAstAdapter.importSource(parsed.file.ast)).toBeUndefined();
  });

  it("reports bindings declared directly by lexical scopes", () => {
    const scoped = parser.parse({
      path: "scope.ts",
      syntax: "ts",
      source: `
        function outer(parameter: unknown) {
          const local = parameter;
          {
            function nested() {}
            class LocalClass {}
          }
        }
        const arrow = ({ value: renamed = 1, ...rest }, [item]) => item;
        const named = function internal(...args) {};
        try {} catch (error) {}
      `
    });
    const scopedNodes = [...walk(scoped.file.ast)];
    const program = scoped.file.ast;
    const outer = scopedNodes.find(
      (item) =>
        item.type === "FunctionDeclaration" &&
        (item.id as OxcNode | undefined)?.name === "outer",
    )!;
    const arrow = scopedNodes.find(
      (item) => item.type === "ArrowFunctionExpression",
    )!;
    const named = scopedNodes.find(
      (item) => item.type === "FunctionExpression",
    )!;
    const catchClause = scopedNodes.find((item) => item.type === "CatchClause")!;
    const blocks = scopedNodes.filter((item) => item.type === "BlockStatement");

    expect(oxcAstAdapter.scopeBindings?.(program)).toEqual([
      "outer",
      "arrow",
      "named"
    ]);
    expect(oxcAstAdapter.scopeBindings?.(outer)).toEqual(["parameter"]);
    expect(oxcAstAdapter.scopeBindings?.(blocks[0]!)).toEqual(["local"]);
    expect(oxcAstAdapter.scopeBindings?.(blocks[1]!)).toEqual([
      "nested",
      "LocalClass"
    ]);
    expect(oxcAstAdapter.scopeBindings?.(arrow)).toEqual([
      "renamed",
      "rest",
      "item"
    ]);
    expect(oxcAstAdapter.scopeBindings?.(named)).toEqual([
      "args",
      "internal"
    ]);
    expect(oxcAstAdapter.scopeBindings?.(catchClause)).toEqual(["error"]);
    expect(oxcAstAdapter.scopeBindings?.(node("Identifier"))).toBeUndefined();
  });

  it("provides traversal, kind, spans, and shallow comparison", () => {
    const object = node("ObjectExpression");
    expect(oxcAstAdapter.kind(object)).toBe("ObjectExpression");
    expect(oxcAstAdapter.isProgram(parsed.file.ast)).toBe(true);
    expect([...oxcAstAdapter.children(object)].length).toBeGreaterThan(0);
    expect(oxcAstAdapter.span(object)).toEqual({
      start: object.range?.[0],
      end: object.range?.[1],
      unit: "utf16-code-unit"
    });
    expect(
      oxcAstAdapter.span({ type: "Identifier", start: 1, end: 2 }),
    ).toEqual({ start: 1, end: 2, unit: "utf16-code-unit" });
    expect(oxcAstAdapter.span({ type: "Identifier" })).toBeUndefined();
    expect(oxcAstAdapter.shallowEqual?.(object, object)).toBe(true);
    expect(
      oxcAstAdapter.shallowEqual?.(
        { type: "BinaryExpression", operator: "+" },
        { type: "BinaryExpression", operator: "-" },
      ),
    ).toBe(false);
  });

  function node(
    type: string,
    predicate: (item: OxcNode) => boolean = () => true,
  ): OxcNode {
    return nodes.find((item) => item.type === type && predicate(item))!;
  }

  function* walk(root: OxcNode): Iterable<OxcNode> {
    yield root;
    for (const child of oxcAstAdapter.children(root)) yield* walk(child);
  }
});
