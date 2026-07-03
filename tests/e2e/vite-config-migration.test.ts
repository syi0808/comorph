import { call, capture, codemod, object, policy } from "comorph";
import { runFixture } from "@comorph/test-utils";
import { describe, expect, it } from "vitest";

describe("public API E2E", () => {
  it("runs the documented Vite migration through the public facade", async () => {
    const transform = codemod("vite-config-migration", ({ files }) => {
      files
        .ts()
        .use(policy.balanced)
        .find(call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`)
        .where(({ defineConfig }) => defineConfig.importedFrom("vite"))
        .edit(({ config }) => {
          const editor = object(config);
          const world = editor.take("hello.world").valueOrSkip();
          editor.set("helloWorld", world);
        });
    });

    const result = await runFixture(transform, {
      name: "vite config",
      path: "vite.config.ts",
      input: `import { defineConfig } from "vite";

export default defineConfig({
  hello: {
    world: true,
    name: "comorph",
  },
});
`,
      output: `import { defineConfig } from "vite";

export default defineConfig({
  hello: {
    name: "comorph",
  },
  helloWorld: true,
});
`,
    });

    expect(result.files[0]?.output).toBe(`import { defineConfig } from "vite";

export default defineConfig({
  hello: {
    name: "comorph",
  },
  helloWorld: true,
});
`);
    expect(result.files[0]?.changed).toBe(true);
    expect(result.diagnostics).toEqual([]);
  });

  it("processes matching files while leaving unrelated files unchanged", async () => {
    const transform = codemod("multi-file", ({ files }) => {
      files
        .ts()
        .find(call`configure(${capture.objectLike("config")})`)
        .edit(({ config }) => object(config).set("version", 2));
    });
    const { runTransform, createOxcParser } = await import("comorph");
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        { path: "a.ts", source: "configure({});\n" },
        { path: "b.ts", source: "other({});\n" },
      ],
    });
    expect(result.files.map((file) => file.output)).toEqual([
      "configure({ version: 2 });\n",
      "other({});\n",
    ]);
  });
});
