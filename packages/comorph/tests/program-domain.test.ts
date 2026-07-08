import { codemod, createOxcParser, identifier, runTransform, stmt } from "comorph";
import { describe, expect, it } from "vitest";

describe("program-level file helpers", () => {
  it("inserts statements after shebang, directives, and imports", async () => {
    const transform = codemod("program-insert", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "Program" })
        .edit(({ file }) => {
          const utils = file.pickLocalName("utils", {
            fallbacks: ["browserUtils", "vitestBrowserUtils"],
          });
          file.insertAfterImports(stmt`const { page, userEvent: user } = ${identifier(utils)};`);
        });
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source:
            "#!/usr/bin/env node\n" +
            '"use strict";\n' +
            'import { utils } from "vitest/browser";\n' +
            "const browserUtils = createUtils();\n" +
            "run();\n",
        },
      ],
    });

    expect(result.files[0]?.output).toBe(
      "#!/usr/bin/env node\n" +
        '"use strict";\n' +
        'import { utils } from "vitest/browser";\n' +
        "const { page, userEvent: user } = vitestBrowserUtils;\n" +
        "const browserUtils = createUtils();\n" +
        "run();\n",
    );
  });

  it("merges multiple insertions at the same import boundary", async () => {
    const transform = codemod("program-insert-many", ({ files }) => {
      files
        .ts()
        .findNode({ kind: "Program" })
        .edit(({ file }) => {
          file.insertAfterImports(stmt`const first = 1;`);
          file.insertAfterImports(stmt`const second = 2;`);
        });
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: 'import value from "pkg";\nrun(value);\n' }],
    });

    expect(result.files[0]?.output).toBe(
      'import value from "pkg";\nconst first = 1;\nconst second = 2;\nrun(value);\n',
    );
  });
});
