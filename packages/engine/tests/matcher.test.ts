import { codemod } from "@comorph/core";
import { runTransform } from "@comorph/engine";
import { createOxcParser } from "@comorph/parser-oxc";
import { call, capture, expr, objectExpr, stmt } from "@comorph/pattern";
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

    expect(seen).toEqual(["named:named.ts", "default:default.ts", "namespace:namespace.ts"]);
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

    expect(seen.filter((item) => item === "identifier")).toHaveLength(1);
    expect(seen).toContain("object.method");
    expect(seen).toContain("import");
    expect(seen).toContain("export");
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
});
