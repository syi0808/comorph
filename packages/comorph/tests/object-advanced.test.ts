import {
  arrayValue,
  call,
  capture,
  codemod,
  createOxcParser,
  literal,
  object,
  runTransform,
} from "comorph";
import type { ObjectEditor } from "@comorph/domain-js";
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

  it("creates missing parent objects by default when setting nested paths", async () => {
    const result = await editObject("configure({ test: { retained: true } });\n", (editor) =>
      editor.set("test.server.deps.external", arrayValue([literal("react")])),
    );
    expect(result.files[0]?.output).toBe(
      'configure({ test: { retained: true, server: { deps: { external: ["react"] } } } });\n',
    );
    expect(result.diagnostics).toEqual([]);
  });

  it("merges multiple insertions under the same created parent object", async () => {
    const result = await editObject("configure({ test: { retained: true } });\n", (editor) => {
      editor.set("test.server.deps.external", true);
      editor.set("test.server.deps.inline", false);
    });
    expect(result.files[0]?.output).toBe(
      "configure({ test: { retained: true, server: { deps: { external: true, inline: false } } } });\n",
    );
    expect(result.diagnostics).toEqual([]);
  });

  it("can disable parent creation for conservative nested sets", async () => {
    const states: string[] = [];
    const result = await editObject("configure({ test: { retained: true } });\n", (editor) => {
      states.push(editor.trySet("test.server.deps.external", true, { createParents: false }).kind);
    });
    expect(states).toEqual(["unsupported"]);
    expect(result.files[0]?.output).toBe("configure({ test: { retained: true } });\n");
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

  it("composes take and set within the same nested object", async () => {
    const result = await editObject(
      "configure({ test: { deps: { optimizer: { web: { enabled: true } } } } });\n",
      (editor) => {
        const value = editor.take("test.deps.optimizer.web").valueOrSkip();
        editor.set("test.deps.optimizer.client", value);
      },
    );
    expect(result.files[0]?.output).toBe(
      "configure({ test: { deps: { optimizer: { client: { enabled: true } } } } });\n",
    );
    expect(result.diagnostics).toEqual([]);
  });

  it("renames keys in place while preserving comments, quote style, and shorthand values", async () => {
    const quoted = await editObject(
      `configure({ 'web': /* keep */ createClient() });\n`,
      (editor) => editor.rename("web", "client").valueOrFail(),
    );
    expect(quoted.files[0]?.output).toBe(`configure({ 'client': /* keep */ createClient() });\n`);

    const shorthand = await editObject("configure({ web });\n", (editor) =>
      editor.rename("web", "client").valueOrFail(),
    );
    expect(shorthand.files[0]?.output).toBe("configure({ client: web });\n");
  });

  it("enumerates object entries with value and property captures", async () => {
    const observed: string[] = [];
    const result = await editObject(
      "configure({ source: { first: 1, second: value } });\n",
      (editor) => {
        for (const entry of editor.entries("source").valueOrFail()) {
          observed.push(`${entry.key}:${entry.value.text()}:${entry.property.key()}`);
          if (entry.key === "second") entry.property.rename("renamed");
        }
      },
    );
    expect(observed).toEqual(["first:1:first", "second:value:second"]);
    expect(result.files[0]?.output).toBe("configure({ source: { first: 1, renamed: value } });\n");
  });

  it("exposes static paths on entry property captures", async () => {
    const paths: unknown[] = [];
    await editObject("configure({ test: { browser: { enabled: true } } });\n", (editor) => {
      for (const entry of editor.entries("test.browser").valueOrFail()) {
        paths.push(entry.property.staticPath());
      }
    });
    expect(paths).toEqual([{ kind: "value", value: "test.browser.enabled" }]);
  });

  it("takes object entries and removes the source object", async () => {
    const observed: string[] = [];
    const result = await editObject(
      "configure({ source: { first: 1, second: value }, target: {} });\n",
      (editor) => {
        const entries = editor.takeEntries("source").valueOrFail();
        for (const entry of entries) {
          observed.push(`${entry.key}:${entry.value.text()}`);
          editor.set(`target.${entry.key}`, entry.value);
        }
      },
    );
    expect(observed).toEqual(["first:1", "second:value"]);
    expect(result.files[0]?.output).toBe("configure({ target: { first: 1, second: value } });\n");
    expect(result.diagnostics).toEqual([]);
  });

  it("exposes pending set/remove state to reads and moves", async () => {
    const states: string[] = [];
    const result = await editObject("configure({ retained: true });\n", (editor) => {
      editor.set("temporary", 1);
      states.push(editor.get("temporary").valueOrFail().value().text());
      states.push(editor.has("temporary").kind);
      const value = editor.take("temporary").valueOrFail();
      states.push(editor.has("temporary").kind);
      editor.set("final", value);
    });
    expect(states).toEqual(["1", "yes", "no"]);
    expect(result.files[0]?.output).toBe("configure({ retained: true, final: 1 });\n");
  });

  it("uses final-state semantics for set then remove and remove then set", async () => {
    const setThenRemove = await editObject(
      "configure({ value: 1, retained: true });\n",
      (editor) => {
        editor.set("value", 2, { overwrite: true });
        editor.remove("value");
      },
    );
    expect(setThenRemove.files[0]?.output).toBe("configure({ retained: true });\n");
    expect(setThenRemove.diagnostics).toEqual([]);

    const removeThenSet = await editObject(
      "configure({ value: 1, retained: true });\n",
      (editor) => {
        editor.remove("value");
        editor.set("value", 2);
      },
    );
    expect(removeThenSet.files[0]?.output).toBe("configure({ value: 2, retained: true });\n");
    expect(removeThenSet.diagnostics).toEqual([]);
  });

  it("merges repeated entry-driven insertions into one safe object edit", async () => {
    const result = await editObject(
      "configure({ source: { first: 1, second: 2 }, target: { retained: true } });\n",
      (editor) => {
        for (const entry of editor.entries("source").valueOrFail()) {
          editor.set(`target.${entry.key}`, entry.value);
        }
        editor.remove("source");
      },
    );
    expect(result.files[0]?.output).toBe(
      "configure({ target: { retained: true, first: 1, second: 2 } });\n",
    );
    expect(result.diagnostics).toEqual([]);
  });

  it("merges adjacent removals instead of producing delimiter overlap", async () => {
    const result = await editObject(
      "configure({ first: 1, second: 2, retained: 3 });\n",
      (editor) => {
        editor.remove("first");
        editor.remove("second");
      },
    );
    expect(result.files[0]?.output).toBe("configure({ retained: 3 });\n");
    expect(result.diagnostics).toEqual([]);
  });

  it("merges multiline removals while preserving trailing-comma style", async () => {
    const result = await editObject(
      `configure({
  first: 1,
  second: 2,
  retained: 3,
});
`,
      (editor) => {
        editor.remove("first");
        editor.remove("second");
      },
    );
    expect(result.files[0]?.output).toBe(`configure({
  retained: 3,
});
`);
    expect(result.diagnostics).toEqual([]);
  });

  it("removes consecutive nested options without treating sibling comments as touched", async () => {
    const result = await editObject(
      `configure({
  test: {
    // keep this coverage context
    coverage: {
      all: true,
      extensions: [".ts"],
      ignoreEmptyLines: true,
      experimentalAstAwareRemapping: true,
      // retained option context
      retained: true,
    },
  },
});
`,
      (editor) => {
        editor.remove("test.coverage.all");
        editor.remove("test.coverage.extensions");
        editor.remove("test.coverage.ignoreEmptyLines");
        editor.remove("test.coverage.experimentalAstAwareRemapping");
      },
    );

    expect(result.files[0]?.output).toBe(`configure({
  test: {
    // keep this coverage context
    coverage: {
      // retained option context
      retained: true,
    },
  },
});
`);
    expect(result.diagnostics).toEqual([]);
  });

  it("plans separated and trailing removal runs from one object final state", async () => {
    const separated = await editObject(
      "configure({ first: 1, keepA: 2, third: 3, keepB: 4 });\n",
      (editor) => {
        editor.remove("first");
        editor.remove("third");
      },
    );
    expect(separated.files[0]?.output).toBe("configure({ keepA: 2, keepB: 4 });\n");
    expect(separated.diagnostics).toEqual([]);

    const trailing = await editObject(
      "configure({ retained: 1, second: 2, third: 3 });\n",
      (editor) => {
        editor.remove("second");
        editor.remove("third");
      },
    );
    expect(trailing.files[0]?.output).toBe("configure({ retained: 1 });\n");
    expect(trailing.diagnostics).toEqual([]);
  });
});
