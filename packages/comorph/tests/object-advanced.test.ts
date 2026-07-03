import { call, capture, codemod, createOxcParser, object, runTransform } from "comorph";
import type { ObjectEditor } from "@comorph/domain-object";
import { describe, expect, it } from "vitest";

async function editObject(source: string, edit: (editor: ObjectEditor) => void) {
  const transform = codemod("advanced-object-edit", ({ files }) => {
    files
      .ts()
      .find(call`configure(${capture.objectLike("config")})`)
      .edit(({ config }) => edit(object(config)));
  });
  return runTransform({
    transform,
    parser: createOxcParser(),
    files: [{ path: "input.ts", source }],
  });
}

describe("advanced ObjectEditor behavior", () => {
  it("appends to multiline objects without a trailing comma", async () => {
    const result = await editObject(
      `configure({
  retained: 1
});
`,
      (editor) => editor.set("added", 2),
    );
    expect(result.files[0]?.output).toBe(`configure({
  retained: 1,
  added: 2
});
`);
  });

  it("preserves trailing-comma style when appending", async () => {
    const result = await editObject(
      `configure({
  retained: 1,
});
`,
      (editor) => editor.set("added", 2),
    );
    expect(result.files[0]?.output).toBe(`configure({
  retained: 1,
  added: 2,
});
`);
  });

  it("can insert the new property first", async () => {
    const result = await editObject("configure({ retained: 1 });\n", (editor) =>
      editor.set("first", true, { insert: "first" }),
    );
    expect(result.files[0]?.output).toBe("configure({ first: true, retained: 1 });\n");
  });

  it("sets empty multiline objects and quotes non-identifier keys", async () => {
    const multiline = await editObject(
      `configure({
});
`,
      (editor) => editor.set(["feature-flag"], null),
    );
    expect(multiline.files[0]?.output).toBe(`configure({
  "feature-flag": null
});
`);
  });

  it("inserts first in multiline objects", async () => {
    const result = await editObject(
      `configure({
  retained: 1,
});
`,
      (editor) => editor.set("first", true, { insert: "first" }),
    );
    expect(result.files[0]?.output).toBe(`configure({
  first: true,
  retained: 1,
});
`);
  });

  it("sets a nested property", async () => {
    const result = await editObject("configure({ nested: { retained: 1 } });\n", (editor) =>
      editor.set("nested.added", "value"),
    );
    expect(result.files[0]?.output).toBe(
      'configure({ nested: { retained: 1, added: "value" } });\n',
    );
  });

  it("overwrites an existing value only when explicitly requested", async () => {
    const result = await editObject("configure({ enabled: false });\n", (editor) =>
      editor.set("enabled", true, { overwrite: true }),
    );
    expect(result.files[0]?.output).toBe("configure({ enabled: true });\n");
  });

  it("removes the last property while preserving the prior property", async () => {
    const result = await editObject("configure({ retained: 1, obsolete: true });\n", (editor) => {
      editor.remove("obsolete");
    });
    expect(result.files[0]?.output).toBe("configure({ retained: 1 });\n");
  });

  it("removes an only property", async () => {
    const result = await editObject("configure({ obsolete: true });\n", (editor) => {
      editor.remove("obsolete");
    });
    expect(result.files[0]?.output).toBe("configure({  });\n");
  });

  it("reports dynamic and ambiguous paths as unknown", async () => {
    const states: string[] = [];
    const dynamic = await editObject("configure({ [key]: true });\n", (editor) =>
      states.push(editor.get("missing").kind, editor.has("missing").kind),
    );
    const ambiguous = await editObject("configure({ value: 1, value: 2 });\n", (editor) =>
      states.push(editor.get("value").kind),
    );
    expect(states).toEqual(["dynamic", "unknown", "ambiguous"]);
    expect(dynamic.files[0]?.changed).toBe(false);
    expect(ambiguous.files[0]?.changed).toBe(false);
  });

  it("honors maximum path depth policies", async () => {
    const states: string[] = [];
    const transform = codemod("depth", ({ files }) => {
      files
        .ts()
        .find(call`configure(${capture.objectLike("config")})`)
        .edit(({ config }) => {
          states.push(object(config, { maxDepth: 1 }).get("a.b").kind);
        });
    });
    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "configure({ a: { b: 1 } });" }],
    });
    expect(states).toEqual(["unsupported"]);
  });

  it("returns remove status without recording unsafe edits", async () => {
    const states: string[] = [];
    await editObject("configure({ ...base });\n", (editor) => {
      states.push(
        editor.remove("missing").kind,
        editor.trySet("nested.value", 1).kind,
        typeof editor.raw(),
      );
    });
    expect(states).toEqual(["unsupported", "unsupported", "object"]);
  });

  it("distinguishes a definitely missing removal", async () => {
    const states: string[] = [];
    await editObject("configure({ retained: 1 });", (editor) => {
      states.push(editor.remove("missing").kind);
    });
    expect(states).toEqual(["missing"]);
  });

  it("follows a single-consumer local const object when enabled", async () => {
    const transform = codemod("const-object", ({ files }) => {
      files
        .ts()
        .find(call`configure(${capture("config")})`)
        .edit(({ config }) => {
          const editor = object(config, {
            followConst: true,
            requireSingleConsumer: true,
          });
          const value = editor.take("hello.world").valueOrSkip();
          expect(value.origin().kind).toBe("const-object");
          editor.set("helloWorld", value);
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "const config = { hello: { world: true } };\n" + "configure(config);\n",
        },
      ],
    });
    expect(result.files[0]?.output).toBe(
      "const config = { helloWorld: true };\nconfigure(config);\n",
    );
  });

  it("rejects local const objects with multiple consumers", async () => {
    const states: string[] = [];
    const transform = codemod("const-consumers", ({ files }) => {
      files
        .ts()
        .find(call`configure(${capture("config")})`)
        .edit(({ config }) => {
          states.push(
            object(config, {
              followConst: true,
              requireSingleConsumer: true,
            }).get("value").kind,
          );
        });
    });
    await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "const config = { value: true };\n" + "use(config);\nconfigure(config);\n",
        },
      ],
    });
    expect(states).toEqual(["multiple-consumers"]);
  });
});
