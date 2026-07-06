import {
  call,
  capture,
  codemod,
  createOxcParser,
  object,
  objectProperty,
  runTransform,
} from "comorph";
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
      files: [{ path: "input.ts", source: "configure({});\n" }],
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
          source: "configure({ obsolete: true, retained: 1 });\n",
        },
      ],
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
      files: [{ path: "input.ts", source }],
    });
    expect(states).toEqual(["value", "no"]);
    expect(result.files[0]?.output).toBe(source);
  });

  it("captures and edits an object property without raw AST access", async () => {
    const observed: string[] = [];
    const transform = codemod("property", ({ files }) => {
      files
        .ts()
        .find(objectProperty`reporters: ${capture("value")}`)
        .edit(({ property, value }) => {
          observed.push(property.key() ?? "", property.value().text(), value.text());
          expect(property.parentObject().text()).toBe("{ reporters: oldValue }");
          property.rename("plugins");
          property.setValue("modern");
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "configure({ reporters: oldValue });\n" }],
    });
    expect(observed).toEqual(["reporters", "oldValue", "oldValue"]);
    expect(result.files[0]?.output).toBe('configure({ plugins: "modern" });\n');
  });

  it("removes captured properties with list delimiters", async () => {
    const transform = codemod("remove-property", ({ files }) => {
      files
        .ts()
        .find(objectProperty`removed: ${capture("value")}`)
        .edit(({ property }) => {
          expect(property.remove().kind).toBe("ok");
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "configure({ kept: 1, removed: 2 });\n" }],
    });
    expect(result.files[0]?.output).toBe("configure({ kept: 1 });\n");
  });

  it("reviews computed property capture edits", async () => {
    const source = "configure({ [key]: oldValue });\n";
    const transform = codemod("computed-property", ({ files }) => {
      files
        .ts()
        .find(objectProperty`[${capture("key")}]: ${capture("value")}`)
        .edit(({ property }) => {
          expect(property.key()).toBeUndefined();
          property.setValue("modern");
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source }],
    });
    expect(result.files[0]?.output).toBe(source);
    expect(result.diagnostics[0]?.code).toBe("object.computed-property");
  });
});
