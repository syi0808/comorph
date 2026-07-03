import { codemod, createOxcParser, runTransform } from "comorph";
import type {
  CallNode,
  ExportDeclarationNode,
  FunctionNode,
  ImportDeclarationNode,
  MemberNode,
  VariableDeclarationNode,
} from "comorph";
import { describe, expect, it } from "vitest";

describe("typed JS node methods", () => {
  it("exposes typed read methods and import mutations", async () => {
    const seen: string[] = [];
    const transform = codemod("typed-nodes", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "CallExpression" })
        .where(({ node }) => node.text().startsWith("target"))
        .edit(({ node }) => {
          const call = node.as<CallNode>("CallExpression")!;
          seen.push(
            `call:${call.callee().text()}:${call.args().items[0]?.text()}:${call.isCalled("target")}:${call.importedFrom("pkg", "target")}:${call.importedFrom("other")}`,
          );
        });
      files
        .ts()
        .findNode({ kind: "MemberExpression" })
        .edit(({ node }) => {
          const member = node.as<MemberNode>("MemberExpression")!;
          seen.push(
            `member:${member.object().text()}:${member.property().text()}:${member.computed()}:${member.path()}`,
          );
        });
      files
        .ts()
        .findNode({ kind: "FunctionDeclaration" })
        .edit(({ node }) => {
          const fn = node.as<FunctionNode>("FunctionDeclaration")!;
          seen.push(
            `function:${fn.name()?.text()}:${fn.params().items.length}:${fn.body().kind()}:${fn.isAsync()}:${fn.isGenerator()}`,
          );
        });
      files
        .ts()
        .findNode({ kind: "VariableDeclaration" })
        .edit(({ node }) => {
          const declaration = node.as<VariableDeclarationNode>("VariableDeclaration")!;
          seen.push(
            `variable:${declaration.declarationKind()}:${declaration.declarators().length}`,
          );
        });
      files
        .ts()
        .findNode({ kind: "ImportDeclaration" })
        .edit(({ node }) => {
          const declaration = node.as<ImportDeclarationNode>("ImportDeclaration")!;
          seen.push(`import:${declaration.source()}:${declaration.specifiers().length}`);
          declaration.addDefault("existing");
          declaration.addNamed("two", "second");
        });
      files
        .ts()
        .findNode({ kind: "ExportNamedDeclaration" })
        .edit(({ node }) => {
          const declaration = node.as<ExportDeclarationNode>("ExportNamedDeclaration")!;
          seen.push(`export:${declaration.source()}:${declaration.specifiers().length}`);
        });
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source:
            'import existing, { one, target } from "pkg";\n' +
            'export { one } from "pkg";\n' +
            "const value = object.member;\n" +
            "async function fn(input) {}\n" +
            "target(1);\n",
        },
      ],
    });

    expect(seen).toEqual([
      "call:target:1:true:true:false",
      "member:object:member:false:object.member",
      "function:fn:1:BlockStatement:true:false",
      "variable:const:1",
      "import:pkg:3",
      "export:pkg:1",
    ]);
    expect(result.files[0]?.output).toMatchInlineSnapshot(`
      "import existing, { one, target, two as second } from "pkg";
      export { one } from "pkg";
      const value = object.member;
      async function fn(input) {}
      target(1);
      "
    `);
  });

  it("removes empty side-effect imports through the typed node API", async () => {
    const transform = codemod("empty-import", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "ImportDeclaration" })
        .edit(({ node }) => node.as<ImportDeclarationNode>("ImportDeclaration")!.removeIfEmpty());
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: 'import "side";\nconst value = 1;' }],
    });
    expect(result.files[0]?.output).toBe("\nconst value = 1;");
  });
});
