import { call, capture, expr, objectExpr } from "@comorph/pattern";
import type { ObjectLikeCapture, PatternCaptures } from "@comorph/types";
import { describe, expect, expectTypeOf, it } from "vitest";

describe("pattern capture validation", () => {
  it("infers named capture types", () => {
    const pattern = call`defineConfig(${capture.objectLike("config")})`;
    type Captures = PatternCaptures<typeof pattern>;
    expectTypeOf<Captures["config"]>().toEqualTypeOf<ObjectLikeCapture>();
    expect(pattern.captureNames).toEqual(["config"]);
  });

  it("rejects duplicate names in one pattern", () => {
    expect(() => expr`${capture("x")} + ${capture("x")}`).toThrow(
      'Duplicate capture name "x" is not allowed.',
    );
  });

  it("rejects reuse of the same capture object", () => {
    const item = capture("item");
    expect(() => expr`${item} + ${item}`).toThrow(/Duplicate capture name/);
  });

  it("rejects duplicates across a nested capture pattern", () => {
    const inner = objectExpr`{ value: ${capture("config")} }`;
    expect(() => call`use(${capture.node("config", inner)})`).toThrow(
      /Duplicate capture name/,
    );
  });

  it("flattens nested capture names", () => {
    const inner = objectExpr`{ value: ${capture("value")} }`;
    const pattern = call`use(${capture.node("argument", inner)})`;
    expect(pattern.captureNames).toEqual(["argument", "value"]);
  });

  it("creates explicit and optional expression captures", () => {
    expect(capture.expression("value").captureType).toBe("expression");
    expect(capture.optional("maybe").captureType).toBe("optional");
  });
});
