import { call, capture, codemod, createOxcParser, object, runTransform } from "comorph";
import { describe, expect, it } from "vitest";

describe("ObjectEditor operations", () => {
  it("sets a property on an empty object", async () => {
    const transform = codemod("set", ({ files }) => {
      files
        .ts()
        .find(call`configure(${capture.objectLike("config")})`)
        .edit(({ config }) => object(config).set("enabled", true));
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "configure({});\n" }]
    });
    expect(result.files[0]?.output).toBe("configure({ enabled: true });\n");
  });

  it("removes a direct property", async () => {
    const transform = codemod("remove", ({ files }) => {
      files
        .ts()
        .find(call`configure(${capture.objectLike("config")})`)
        .edit(({ config }) => {
          object(config).remove("obsolete");
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: "configure({ obsolete: true, retained: 1 });\n"
        }
      ]
    });
    expect(result.files[0]?.output).toBe("configure({ retained: 1 });\n");
  });

  it("supports get and has without recording edits", async () => {
    const states: string[] = [];
    const transform = codemod("read", ({ files }) => {
      files
        .ts()
        .find(call`configure(${capture.objectLike("config")})`)
        .edit(({ config }) => {
          const editor = object(config);
          states.push(editor.get("enabled").kind, editor.has("missing").kind);
        });
    });
    const source = "configure({ enabled: true });\n";
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source }]
    });
    expect(states).toEqual(["value", "no"]);
    expect(result.files[0]?.output).toBe(source);
  });
});
