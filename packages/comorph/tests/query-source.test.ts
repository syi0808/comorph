import { capture, objectProperty, querySource } from "comorph";
import { describe, expect, it } from "vitest";

describe("read-only querySource", () => {
  it("runs pattern queries without producing edits", () => {
    const query = querySource(
      `
export default {
  poolOptions: true,
  retained: false,
};
`,
      { filePath: "config.ts", language: "jsLike" },
    );

    expect(query.find(objectProperty`poolOptions: ${capture("value")}`).some()).toBe(true);
    expect(
      query.find(objectProperty`${capture.identifier("name")}: ${capture("value")}`).count(),
    ).toBe(2);
  });

  it("supports where and forEach for scanner findings", () => {
    const findings: { message: string; range: { start: number; end: number } | undefined }[] = [];
    const query = querySource("export default { poolOptions: true, other: false };\n", {
      filePath: "config.ts",
      language: "jsLike",
    });

    query
      .find(objectProperty`${capture.identifier("name")}: ${capture("value")}`)
      .where(({ name }) => name.name() === "poolOptions")
      .forEach(({ property }) => {
        findings.push({
          message: "poolOptions is deprecated",
          range: property.span(),
        });
      });

    expect(findings).toEqual([
      {
        message: "poolOptions is deprecated",
        range: { start: 17, end: 34, unit: "utf16-code-unit" },
      },
    ]);
  });

  it("reports static object-property paths and preserves ambiguity", () => {
    const paths: unknown[] = [];
    const query = querySource(
      "export default { test: { deps: { external: true }, duplicate: 1, duplicate: 2 }, uncertain: { ...base, option: true } };\n",
      { filePath: "config.ts", language: "jsLike" },
    );

    query
      .find(objectProperty`${capture("key")}: ${capture("value")}`)
      .forEach(({ property }) => paths.push(property.staticPath()));

    expect(paths).toContainEqual({ kind: "value", value: "test.deps.external" });
    expect(paths).toContainEqual({ kind: "ambiguous" });
    expect(paths).toContainEqual({ kind: "unknown" });
  });
});
