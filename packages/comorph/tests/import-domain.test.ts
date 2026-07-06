import { codemod, createOxcParser, imports, runTransform } from "comorph";
import { describe, expect, it } from "vitest";

describe("import domain", () => {
  it("adds default/named imports and removes named imports with aliases", async () => {
    const transform = codemod("imports", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "Program" })
        .edit(() => {
          const manager = imports();
          manager.removeNamed("Button", "@mui/material");
          manager.addDefault("Button", "@mui/material/Button");
          manager.addNamed("useState", "react");
        });
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source:
            'import { Button, type Props, keep as alias } from "@mui/material";\n' +
            "const value: Props = alias;\n",
        },
      ],
    });

    expect(result.files[0]?.output).toBe(
      'import Button from "@mui/material/Button";\n' +
        'import { useState } from "react";\n' +
        'import { type Props, keep as alias } from "@mui/material";\n' +
        "const value: Props = alias;\n",
    );
  });

  it("removes an empty named import declaration", async () => {
    const transform = codemod("remove-import", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "Program" })
        .edit(() => imports().removeNamed("unused", "pkg"));
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: 'import { unused } from "pkg";\nconst value = 1;\n',
        },
      ],
    });

    expect(result.files[0]?.output).toBe("\nconst value = 1;\n");
  });

  it("rolls back comment-sensitive import edits for review", async () => {
    const source = 'import { value /* keep */ } from "pkg";\nvalue();\n';
    const transform = codemod("comment-import", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "Program" })
        .edit(() => {
          imports().removeNamed("value", "pkg");
          imports().addNamed("other", "other-pkg");
        });
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source }],
    });

    expect(result.files[0]?.output).toBe(source);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "patch.comment-sensitive",
          "confidence": "needs-review",
          "file": "input.ts",
          "message": "Import from "pkg" has attached comments and was not changed.",
          "severity": "review",
        },
      ]
    `);
  });

  it("merges default, namespace, side-effect, and type-only import shapes", async () => {
    const transform = codemod("import-shapes", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "Program" })
        .edit(() => {
          const manager = imports();
          expect(imports()).toBe(manager);
          manager.addDefault("current", "pkg");
          manager.addNamed("added", "pkg");
          manager.addDefault("fallback", "space");
          manager.addNamed("sideValue", "side");
          manager.addNamed("RuntimeType", "types");
          manager.removeNamed("missing", "pkg");
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source:
            'import current from "pkg";\n' +
            'import * as ns from "space";\n' +
            'import "side";\n' +
            'import type { RuntimeType } from "types";\n',
        },
      ],
    });
    expect(result.files[0]?.output).toMatchInlineSnapshot(`
      "import { RuntimeType } from "types";
      import current, { added } from "pkg";
      import fallback, * as ns from "space";
      import { sideValue } from "side";
      import type { RuntimeType } from "types";
      "
    `);
  });

  it("reviews conflicting default imports", async () => {
    const source = 'import current from "pkg";\n';
    const transform = codemod("import-conflict", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "Program" })
        .edit(() => imports().addDefault("other", "pkg"));
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source }],
    });
    expect(result.files[0]?.output).toBe(source);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "import.target-exists",
          "confidence": "needs-review",
          "file": "input.ts",
          "message": "A default import from "pkg" already exists as "current".",
          "severity": "review",
        },
      ]
    `);
  });

  it("moves, renames, and changes sources for named imports", async () => {
    const transform = codemod("modernize-imports", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "Program" })
        .edit(() => {
          const manager = imports();
          manager.moveNamed({
            imported: "WorkspaceSpec",
            from: "vitest",
            to: "vitest/node",
            newImported: "TestSpecification",
            typeOnly: true,
          });
          manager.renameNamed({
            imported: "legacy",
            source: "helpers",
            newImported: "modern",
          });
          manager.changeSource({ from: "@old/pkg", to: "@new/pkg" });
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source:
            'import type { WorkspaceSpec } from "vitest";\n' +
            'import { legacy as local } from "helpers";\n' +
            'import value from "@old/pkg";\n',
        },
      ],
    });
    expect(result.files[0]?.output).toBe(
      'import { type TestSpecification } from "vitest/node";\n' +
        "\n" +
        'import { modern as local } from "helpers";\n' +
        'import value from "@new/pkg";\n',
    );
  });
});
