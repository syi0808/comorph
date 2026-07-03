import { codemod } from "@comorph/core";
import { runTransform } from "@comorph/engine";
import { createOxcParser } from "@comorph/parser-oxc";
import {
  arrayExpr,
  call,
  capture,
  decl,
  exportDecl,
  expr,
  importDecl,
  jsx,
  objectExpr,
  stmt,
} from "@comorph/pattern";
import { describe, expect, it, vi } from "vitest";

describe("call matcher", () => {
  it("extracts captures and resolves imported symbols", async () => {
    const seen = vi.fn();
    const transform = codemod("matcher", ({ files }) => {
      files
        .ts()
        .find(call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`)
        .where(({ defineConfig }) => defineConfig.importedFrom("vite"))
        .edit(({ config }) => {
          seen(config.raw());
        });
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "vite.config.ts",
          source:
            'import { defineConfig } from "vite";\n' +
            "export default defineConfig({ enabled: true });\n",
        },
        {
          path: "other.ts",
          source: "defineConfig({ enabled: true });\n",
        },
      ],
    });

    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("distinguishes named import names from local aliases", async () => {
    const seen: string[] = [];
    const transform = codemod("named-imports", ({ files }) => {
      files
        .ts()
        .find(call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`)
        .where(({ defineConfig }) => defineConfig.importedFrom("vite", "defineConfig"))
        .edit(({ config }) => {
          seen.push(config.file.path);
        });
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "direct.ts",
          source: 'import { defineConfig } from "vite";\n' + "defineConfig({});\n",
        },
        {
          path: "wrong-alias.ts",
          source: 'import { foo as defineConfig } from "vite";\n' + "defineConfig({});\n",
        },
      ],
    });

    expect(seen).toEqual(["direct.ts"]);
  });

  it("does not treat type-only imports as runtime bindings", async () => {
    const seen: string[] = [];
    const transform = codemod("type-only-imports", ({ files }) => {
      files
        .ts()
        .find(
          call`${capture.reference("callee", {
            kind: "call-callee",
          })}(${capture.objectLike("config")})`,
        )
        .where(({ callee }) => callee.importedFrom("vite", "defineConfig"))
        .edit(({ callee }) => seen.push(callee.name()));
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "declaration.ts",
          source: 'import type { defineConfig } from "vite";\n' + "defineConfig({});\n",
        },
        {
          path: "specifier.ts",
          source: 'import { type defineConfig, other } from "vite";\n' + "defineConfig({});\n",
        },
      ],
    });

    expect(seen).toEqual([]);
  });

  it("resolves aliased, default, and namespace import kinds", async () => {
    const seen: string[] = [];
    const transform = codemod("import-kinds", ({ files }) => {
      files
        .ts()
        .find(
          call`${capture.reference("callee", {
            kind: "call-callee",
          })}(${capture.objectLike("config")})`,
        )
        .where(({ callee }) => callee.importedFrom("vite", "defineConfig"))
        .edit(({ config }) => {
          seen.push(`named:${config.file.path}`);
        });
      files
        .ts()
        .find(call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`)
        .where(({ defineConfig }) => defineConfig.importedAsDefaultFrom("vite"))
        .edit(({ config }) => {
          seen.push(`default:${config.file.path}`);
        });
      files
        .ts()
        .find(call`${capture.reference("vite")}.defineConfig(${capture.objectLike("config")})`)
        .where(({ vite }) => vite.importedAsNamespaceFrom("vite"))
        .edit(({ config }) => {
          seen.push(`namespace:${config.file.path}`);
        });
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "named.ts",
          source: 'import { defineConfig as dc } from "vite";\n' + "dc({});\n",
        },
        {
          path: "default.ts",
          source: 'import defineConfig from "vite";\ndefineConfig({});\n',
        },
        {
          path: "namespace.ts",
          source: 'import * as vite from "vite";\n' + "vite.defineConfig({});\n",
        },
      ],
    });

    expect(seen).toEqual([
      "named:named.ts",
      "default:default.ts",
      "named:namespace.ts",
      "namespace:namespace.ts",
    ]);
  });

  it("rejects imported references shadowed by inner declarations", async () => {
    const seen = vi.fn();
    const transform = codemod("shadowing", ({ files }) => {
      files
        .ts()
        .find(call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`)
        .where(({ defineConfig }) => defineConfig.importedFrom("vite", "defineConfig"))
        .edit(seen);
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: `
            import { defineConfig } from "vite";
            defineConfig({});
            {
              const defineConfig = local;
              {
                defineConfig({});
              }
            }
            {
              function defineConfig() {}
              defineConfig({});
            }
            {
              class defineConfig {}
              defineConfig({});
            }
            function nested(defineConfig) {
              defineConfig({});
            }
          `,
        },
      ],
    });

    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("reports a local binding that shadows an import", async () => {
    const seen: string[] = [];
    const transform = codemod("shadow-state", ({ files }) => {
      files
        .ts()
        .find(
          call`${capture.reference("callee", {
            kind: "call-callee",
          })}(${capture.objectLike("config")})`,
        )
        .where(({ callee }) => callee.name() === "defineConfig")
        .edit(({ callee }) => {
          seen.push(
            `${callee.binding()?.kind()}:${callee.isLocalBinding()}:${callee.isShadowed()}`,
          );
        });
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: `
            import { defineConfig } from "vite";
            defineConfig({});
            {
              const defineConfig = local;
              defineConfig({});
            }
          `,
        },
      ],
    });

    expect(seen).toEqual(["import:false:false", "const:true:true"]);
  });

  it("exposes reference binding state for imports, locals, and globals", async () => {
    const seen: string[] = [];
    const transform = codemod("binding-state", ({ files }) => {
      files
        .ts()
        .find(
          call`${capture.reference("callee", {
            kind: "call-callee",
          })}(${capture.objectLike("config")})`,
        )
        .edit(({ callee }) => {
          seen.push(
            [
              callee.name(),
              callee.binding()?.kind() ?? "none",
              callee.isLocalBinding(),
              callee.isGlobal(),
              callee.isShadowed(),
            ].join(":"),
          );
        });
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: `
            import { defineConfig as imported } from "vite";
            imported({});
            function demo(local) {
              local({});
              globalCall({});
              {
                var functionScoped = local;
              }
              functionScoped({});
              object.method({});
            }
          `,
        },
      ],
    });

    expect(seen).toEqual([
      "imported:import:false:false:false",
      "local:parameter:true:false:false",
      "globalCall:global:false:true:false",
      "functionScoped:var:true:false:false",
      "object.method:global:false:true:false",
    ]);
  });

  it("supports the symbols escape hatch without implicit context keys", async () => {
    const seen = vi.fn();
    const transform = codemod("symbols", ({ files }) => {
      files
        .ts()
        .find(call`defineConfig(${capture.objectLike("config")})`)
        .where(
          ({ symbols }) =>
            symbols.reference("defineConfig")?.importedFrom("vite", "defineConfig") === true,
        )
        .edit(seen);
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: 'import { defineConfig } from "vite";\n' + "defineConfig({});\n",
        },
      ],
    });

    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("applies expectedName and reference kind filters", async () => {
    const shorthand = vi.fn();
    const calleeOnly = vi.fn();
    const transform = codemod("reference-filters", ({ files }) => {
      files
        .ts()
        .find(call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`)
        .edit(shorthand);
      files
        .ts()
        .find(
          call`${capture.reference("target", {
            expectedName: "createConfig",
            kind: "call-callee",
          })}(${capture.objectLike("config")})`,
        )
        .edit(calleeOnly);
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "defineConfig({}); createConfig({}); other({});",
        },
      ],
    });

    expect(shorthand).toHaveBeenCalledTimes(1);
    expect(calleeOnly).toHaveBeenCalledTimes(1);
  });

  it("matches standalone identifiers, members, and specifier positions", async () => {
    const seen: string[] = [];
    const transform = codemod("reference-positions", ({ files }) => {
      files
        .ts()
        .find(expr`${capture.reference("standalone")}`)
        .where(({ standalone }) => standalone.name() === "standalone")
        .edit(() => seen.push("identifier"));
      files
        .ts()
        .find(
          call`${capture.reference("member", {
            kind: "member",
          })}()`,
        )
        .edit(({ member }) => seen.push(member.name()));
      files
        .ts()
        .find(
          stmt`import { original as ${capture.reference("local", {
            expectedName: "alias",
            kind: "import-specifier",
          })} } from "pkg";`,
        )
        .where(({ local }) => local.importedFrom("pkg", "original"))
        .edit(({ local }) => {
          seen.push(local.declaration() === undefined ? "missing" : "import");
        });
      files
        .ts()
        .find(
          stmt`export { ${capture.reference("exported", {
            expectedName: "value",
            kind: "export-specifier",
          })} as publicValue };`,
        )
        .edit(() => seen.push("export"));
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: `
            import { original as alias } from "pkg";
            const value = standalone;
            const keyed = { standalone: true };
            object.method();
            export { value as publicValue };
          `,
        },
      ],
    });

    expect(seen).toMatchInlineSnapshot(`
      [
        "identifier",
        "object.method",
        "import",
        "export",
      ]
    `);
  });

  it("returns the declaration and references for a resolved binding", async () => {
    const counts: number[] = [];
    const transform = codemod("binding-references", ({ files }) => {
      files
        .ts()
        .find(call`${capture.reference("use")}(${capture.objectLike("config")})`)
        .edit(({ use }) => {
          counts.push(use.references().length);
          expect(use.declaration()).toBeDefined();
          expect(use.binding()?.isImport()).toBe(false);
        });
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "const use = (value) => value; use({}); use({});",
        },
      ],
    });

    expect(counts).toEqual([2, 2]);
  });

  it("matches and flattens capture.node inner captures", async () => {
    const seen: string[] = [];
    const transform = codemod("nested", ({ files }) => {
      const shape = objectExpr`{ value: ${capture("value")} }`;
      files
        .ts()
        .find(call`use(${capture.node("argument", shape)})`)
        .edit(({ argument, value }) => {
          seen.push(
            argument.span() === undefined || value.span() === undefined ? "missing" : "matched",
          );
        });
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "use({ value: 42 });" }],
    });
    expect(seen).toEqual(["matched"]);
  });

  it("does not match a different call shape", async () => {
    const seen = vi.fn();
    const transform = codemod("shape", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(seen);
    });
    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "other(1); target(1, 2);" }],
    });
    expect(seen).not.toHaveBeenCalled();
  });

  it("matches declaration, array, JSX, import, and export pattern roots", async () => {
    const seen: string[] = [];
    const transform = codemod("v0-pattern-roots", ({ files }) => {
      files
        .ts()
        .find(decl`function target() {}`)
        .edit(() => seen.push("decl"));
      files
        .ts()
        .find(arrayExpr`[1, 2]`)
        .edit(() => seen.push("array"));
      files
        .tsx()
        .find(jsx`<Button color="red" />`)
        .edit(() => seen.push("jsx"));
      files
        .ts()
        .find(importDecl`import { value } from "pkg"`)
        .edit(() => seen.push("import"));
      files
        .ts()
        .find(exportDecl`export { value }`)
        .edit(() => seen.push("export"));
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source:
            'import { value } from "pkg";\n' +
            "function target() {}\n" +
            "function other() {}\n" +
            "const values = [1, 2];\n" +
            "export { value };\n",
        },
        {
          path: "view.tsx",
          source: 'const view = <Button color="red" />;\nconst other = <Card color="red" />;',
        },
      ],
    });

    expect(seen).toEqual(["decl", "array", "import", "export", "jsx"]);
  });

  it("distinguishes JSX names, bigint values, and regexp descriptors", async () => {
    const seen: string[] = [];
    const transform = codemod("scalar-conformance", ({ files }) => {
      files
        .tsx()
        .find(jsx`<Button color="red" />`)
        .edit(() => seen.push("jsx"));
      files
        .ts()
        .find(expr`1n`)
        .edit(() => seen.push("bigint"));
      files
        .ts()
        .find(expr`/a/g`)
        .edit(() => seen.push("regexp"));
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.tsx",
          source: 'const a = <Card color="red" />;\n' + "const b = 2n;\n" + "const c = /b/i;\n",
        },
      ],
    });

    expect(seen).toEqual([]);
  });

  it("matches optional and variadic list captures", async () => {
    const seen: string[] = [];
    const transform = codemod("list-captures", ({ files }) => {
      files
        .ts()
        .find(call`optional(${capture.optional("value")})`)
        .edit(({ value }) => seen.push(`optional:${value.value?.text() ?? "none"}`));
      files
        .ts()
        .find(call`args(${capture.args("items")})`)
        .edit(({ items }) => seen.push(`args:${items.items.map((item) => item.text()).join(",")}`));
      files
        .ts()
        .find(arrayExpr`[0, ${capture.many("middle")}, 3]`)
        .edit(({ middle }) =>
          seen.push(`many:${middle.items.map((item) => item.text()).join(",")}`),
        );
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source:
            "optional(); optional(value); optional(a, b);\n" +
            "args(); args(1, 2);\n" +
            "const values = [0, 1, 2, 3];\n",
        },
      ],
    });

    expect(seen).toEqual(["optional:none", "optional:value", "args:", "args:1,2", "many:1,2"]);
  });

  it("captures function params/body and JSX/import/export lists", async () => {
    const seen: string[] = [];
    const transform = codemod("profile-lists", ({ files }) => {
      files
        .ts()
        .find(
          decl`function target(${capture.params("params")}) {
            ${capture.body("body")}
          }`,
        )
        .edit(({ params, body }) => {
          seen.push(
            `function:${params.items.map((item) => item.text()).join(",")}:${body.items.length}`,
          );
        });
      files
        .tsx()
        .find(jsx`<Button ${capture.props("props")} />`)
        .edit(({ props }) => seen.push(`jsx:${props.items.map((item) => item.text()).join(",")}`));
      files
        .ts()
        .find(importDecl`import { ${capture.imports("imports")} } from "pkg"`)
        .edit(({ imports }) => seen.push(`imports:${imports.items.length}`));
      files
        .ts()
        .find(exportDecl`export { ${capture.exports("exports")} }`)
        .edit(({ exports }) => seen.push(`exports:${exports.items.length}`));
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source:
            'import { one, two as second } from "pkg";\n' +
            "function target(first, second) { first(); second(); }\n" +
            "export { one, second };\n",
        },
        {
          path: "input.tsx",
          source: '<Button color="red" disabled />;',
        },
      ],
    });

    expect(seen).toEqual([
      "function:first,second:2",
      "imports:2",
      "exports:2",
      'jsx:color="red",disabled',
    ]);
  });

  it("captures imported JSX tag references and variadic children", async () => {
    const seen: string[] = [];
    const transform = codemod("jsx-reference-and-children", ({ files }) => {
      files
        .tsx()
        .find(
          jsx`<${capture.reference("component", {
            kind: "identifier",
          })} ${capture.props("props")} />`,
        )
        .where(({ component }) => component.importedFrom("ui", "Button"))
        .edit(({ component }) => seen.push(`component:${component.name()}`));
      files
        .tsx()
        .find(jsx`<Panel>{${capture.many("children")}}</Panel>`)
        .edit(({ children }) => seen.push(`children:${children.items.length}`));
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.tsx",
          source:
            'import { Button as Action } from "ui";\n' +
            "const button = <Action disabled />;\n" +
            "const panel = <Panel><span>one</span><span>two</span></Panel>;\n",
        },
      ],
    });

    expect(seen).toEqual(["component:Action", "children:2"]);
  });

  it("captures whole statements and declarations with typed captures", async () => {
    const statements: string[] = [];
    const declarations: string[] = [];
    const transform = codemod("typed-whole-node", ({ files }) => {
      files
        .ts()
        .find(stmt`${capture.statement("statement")}`)
        .edit(({ statement }) => statements.push(statement.text()));
      files
        .ts()
        .find(decl`${capture.declaration("declaration")}`)
        .edit(({ declaration }) => declarations.push(declaration.kind()));
    });

    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "const value = 1;\nfunction target() {}\ntarget();\n",
        },
      ],
    });

    expect(statements).toEqual(["const value = 1;", "function target() {}", "{}", "target();"]);
    expect(declarations).toEqual(["VariableDeclaration", "FunctionDeclaration"]);
  });

  it("enforces identifier and literal capture kinds", async () => {
    const seen: string[] = [];
    const transform = codemod("typed-scalars", ({ files }) => {
      files
        .ts()
        .find(call`id(${capture.identifier("value")})`)
        .edit(({ value }) => seen.push(`id:${value.name()}`));
      files
        .ts()
        .find(call`literal(${capture.literal("value")})`)
        .edit(({ value }) => seen.push(`literal:${String(value.value())}`));
    });
    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "id(name); id(1); literal(1); literal(name);",
        },
      ],
    });
    expect(seen).toEqual(["id:name", "literal:1"]);
  });

  it("supports member expressions as semantic call-callee references", async () => {
    const seen: string[] = [];
    const transform = codemod("member-reference", ({ files }) => {
      files
        .ts()
        .find(
          call`${capture.reference("callee", {
            expectedName: "vite.defineConfig",
            kind: "call-callee",
          })}(${capture.objectLike("config")})`,
        )
        .where(({ callee }) => callee.importedFrom("vite", "defineConfig"))
        .edit(({ callee }) => seen.push(callee.name()));
    });
    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: 'import * as vite from "vite";\n' + "vite.defineConfig({}); vite.other({});\n",
        },
      ],
    });
    expect(seen).toEqual(["vite.defineConfig"]);
  });

  it("renames an identifier binding without touching a shadowed binding", async () => {
    const transform = codemod("rename-binding", ({ files }) => {
      files
        .ts()
        .find(call`rename(${capture.identifier("identifier")})`)
        .edit(({ identifier }) => identifier.rename("renamed"));
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source:
            "const value = 1;\n" +
            "rename(value); use(value);\n" +
            "{ const value = 2; use(value); }\n",
        },
      ],
    });
    expect(result.files[0]?.output).toBe(
      "const renamed = 1;\n" +
        "rename(renamed); use(renamed);\n" +
        "{ const value = 2; use(value); }\n",
    );
  });

  it("preserves an imported name while renaming its local alias", async () => {
    const transform = codemod("rename-import", ({ files }) => {
      files
        .ts()
        .find(call`use(${capture.identifier("identifier")})`)
        .edit(({ identifier }) => identifier.rename("renamed"));
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: 'import { original as local } from "pkg";\n' + "use(local); local();\n",
        },
      ],
    });
    expect(result.files[0]?.output).toBe(
      'import { original as renamed } from "pkg";\n' + "use(renamed); renamed();\n",
    );
  });
});
