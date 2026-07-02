import { applyPatches } from "@comorph/patch";
import { describe, expect, it } from "vitest";

describe("applyPatches", () => {
  it("applies patches from the end of the source", () => {
    expect(
      applyPatches("abcdef", [
        { range: { start: 1, end: 3 }, replacement: "X" },
        { range: { start: 4, end: 6 }, replacement: "Y" }
      ]),
    ).toBe("aXdY");
  });

  it("rejects overlapping patches", () => {
    expect(() =>
      applyPatches("abcdef", [
        { range: { start: 1, end: 4 }, replacement: "" },
        { range: { start: 3, end: 5 }, replacement: "" }
      ]),
    ).toThrow(/Overlapping/);
  });

  it("rejects out-of-bounds ranges", () => {
    expect(() =>
      applyPatches("abc", [
        { range: { start: 0, end: 4 }, replacement: "" }
      ]),
    ).toThrow(/Invalid patch range/);
  });
});
