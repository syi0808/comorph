import {
  createPathFailure,
  parseObjectPath,
  stringifyObjectPath
} from "@comorph/domain-object";
import {
  FailEditSignal,
  ReviewEditSignal,
  SkipEditSignal
} from "@comorph/edit";
import { describe, expect, it } from "vitest";

describe("object path results", () => {
  it("parses string and array paths", () => {
    expect(parseObjectPath("a.b")).toEqual(["a", "b"]);
    expect(parseObjectPath(["a.b", "c"])).toEqual(["a.b", "c"]);
    expect(stringifyObjectPath(["a", "b"])).toBe("a.b");
    expect(() => parseObjectPath("a..b")).toThrow(/non-empty/);
    expect(() => parseObjectPath([])).toThrow(/non-empty/);
  });

  it("maps every failure kind to a stable diagnostic code", () => {
    const expected = {
      missing: "path.missing",
      "from-spread": "path.from-spread",
      "overridden-by-spread": "path.overridden-by-spread",
      dynamic: "path.dynamic",
      ambiguous: "path.ambiguous",
      "multiple-consumers": "object.multiple-consumers",
      unsupported: "path.unsupported"
    } as const;

    for (const [kind, code] of Object.entries(expected)) {
      const failure = createPathFailure(
        kind as keyof typeof expected,
        "config.value",
      );
      try {
        failure.valueOrSkip();
      } catch (error) {
        expect(error).toBeInstanceOf(SkipEditSignal);
        expect((error as SkipEditSignal).diagnostic.code).toBe(code);
      }
    }
  });

  it("supports review and failure escalation", () => {
    expect(() => createPathFailure("missing", "x").valueOrReview("review")).toThrow(
      ReviewEditSignal,
    );
    expect(() => createPathFailure("missing", "x").valueOrFail("fail")).toThrow(
      FailEditSignal,
    );
  });
});
