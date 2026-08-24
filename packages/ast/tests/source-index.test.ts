import { createSourceIndex } from "@comorph/ast";
import { describe, expect, it } from "vitest";

describe("SourceIndex", () => {
  it("passes UTF-16 spans through for ASCII source", () => {
    const index = createSourceIndex("const value = 1;\n");
    expect(
      index.toPatchRange({
        start: 6,
        end: 11,
        unit: "utf16-code-unit",
      }),
    ).toEqual({ start: 6, end: 11 });
    expect(index.text({ start: 6, end: 11 })).toBe("value");
  });

  it("converts UTF-8 byte offsets to UTF-16 code units", () => {
    const source = "한😀x";
    const index = createSourceIndex(source);
    expect(index.toPatchRange({ start: 3, end: 7, unit: "utf8-byte" })).toEqual({
      start: 1,
      end: 3,
    });
    expect(index.text({ start: 1, end: 3 })).toBe("😀");
  });

  it("rejects offsets inside a UTF-8 code point", () => {
    const index = createSourceIndex("한");
    expect(() => index.toPatchRange({ start: 1, end: 3, unit: "utf8-byte" })).toThrow(
      /UTF-8 source boundary/,
    );
  });

  it("finds line boundaries", () => {
    const index = createSourceIndex("first\nsecond\nthird");
    expect(index.lineStart(9)).toBe(6);
    expect(index.lineEnd(9)).toBe(12);
    expect(index.lineEnd(13)).toBe(18);
  });

  it("rejects invalid and reversed UTF-16 ranges", () => {
    const index = createSourceIndex("abc");
    expect(() => index.toPatchRange({ start: -1, end: 1, unit: "utf16-code-unit" })).toThrow(
      /Invalid UTF-16/,
    );
    expect(() => index.toPatchRange({ start: 2, end: 1, unit: "utf16-code-unit" })).toThrow(
      /after end/,
    );
    expect(() => index.text({ start: 2, end: 1 })).toThrow(/after end/);
  });
});
