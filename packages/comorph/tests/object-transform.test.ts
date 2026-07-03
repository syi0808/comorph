import { call, capture, codemod, createOxcParser, object, runTransform } from "comorph";
import { describe, expect, it } from "vitest";

const migrate = codemod("object-path-migration", ({ files }) => {
  files
    .ts()
    .find(call`defineConfig(${capture.objectLike("config")})`)
    .edit(({ config }) => {
      const editor = object(config);
      const world = editor.take("hello.world").valueOrSkip();
      editor.set("helloWorld", world);
    });
});

async function transform(source: string) {
  const result = await runTransform({
    transform: migrate,
    parser: createOxcParser(),
    files: [{ path: "vite.config.ts", source }],
  });
  return {
    output: result.files[0]?.output,
    diagnostics: result.diagnostics,
  };
}

describe("object path migration", () => {
  it("moves a nested value and removes an empty parent", async () => {
    const input = `defineConfig({
  hello: {
    world: true,
  },
});
`;
    const result = await transform(input);
    expect(result.output).toBe(`defineConfig({
  helloWorld: true,
});
`);
    expect(result.diagnostics).toEqual([]);
  });

  it("keeps non-empty parent properties", async () => {
    const input = `defineConfig({
  hello: {
    world: true,
    name: "yein",
  },
});
`;
    const result = await transform(input);
    expect(result.output).toBe(`defineConfig({
  hello: {
    name: "yein",
  },
  helloWorld: true,
});
`);
  });

  it("turns shorthand syntax into an assignment value", async () => {
    const input = `const world = true;

defineConfig({
  hello: {
    world,
  },
});
`;
    const result = await transform(input);
    expect(result.output).toBe(`const world = true;

defineConfig({
  helloWorld: world,
});
`);
  });

  it("handles a non-ASCII prefix without shifting patches", async () => {
    const input = `const label = "한😀";
defineConfig({ hello: { world: true } });
`;
    const result = await transform(input);
    expect(result.output).toBe(`const label = "한😀";
defineConfig({ helloWorld: true });
`);
  });

  it("skips a value overridden by a later spread", async () => {
    const input = `defineConfig({
  hello: {
    world: true,
    ...base,
  },
});
`;
    const result = await transform(input);
    expect(result.output).toBe(input);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "path.overridden-by-spread",
          "confidence": "safe",
          "file": "vite.config.ts",
          "message": "Object path "hello.world" may be overridden by a later spread.",
          "severity": "skipped",
        },
      ]
    `);
  });

  it("rolls back take when the target already exists", async () => {
    const input = `defineConfig({
  hello: { world: true },
  helloWorld: false,
});
`;
    const result = await transform(input);
    expect(result.output).toBe(input);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "path.target-exists",
          "confidence": "needs-review",
          "file": "vite.config.ts",
          "message": "Object path "helloWorld" already exists.",
          "severity": "review",
        },
      ]
    `);
  });

  it("reports a missing source path", async () => {
    const input = "defineConfig({ hello: {} });\n";
    const result = await transform(input);
    expect(result.output).toBe(input);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "path.missing",
          "confidence": "safe",
          "file": "vite.config.ts",
          "message": "Object path "hello.world" does not exist.",
          "severity": "skipped",
        },
      ]
    `);
  });

  it("reports a path that may come from a spread", async () => {
    const input = "defineConfig({ ...base });\n";
    const result = await transform(input);
    expect(result.output).toBe(input);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "path.from-spread",
          "confidence": "safe",
          "file": "vite.config.ts",
          "message": "Object path "hello.world" may come from a spread.",
          "severity": "skipped",
        },
      ]
    `);
  });

  it("does not move comment-sensitive properties", async () => {
    const input = `defineConfig({
  // retained context
  hello: { world: true },
});
`;
    const result = await transform(input);
    expect(result.output).toBe(input);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "patch.comment-sensitive",
          "confidence": "needs-review",
          "file": "vite.config.ts",
          "message": "The edit touches a comment-sensitive range; no changes were applied.",
          "range": {
            "end": 61,
            "start": 14,
          },
          "severity": "review",
        },
        {
          "code": "patch.comment-sensitive",
          "confidence": "needs-review",
          "file": "vite.config.ts",
          "message": "The edit touches a comment-sensitive range; no changes were applied.",
          "range": {
            "end": 61,
            "start": 14,
          },
          "severity": "review",
        },
      ]
    `);
  });
});
