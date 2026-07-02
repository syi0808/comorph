import { call, capture, codemod, expr, object, objectExpr } from "comorph";
import type {
  ExpressionCapture,
  NodeCapture,
  ObjectLikeCapture,
  OptionalCapture,
  PatternCaptures,
} from "@comorph/types";

type Equal<Left, Right> =
  (<Value>() => Value extends Left ? 1 : 2) extends <Value>() => Value extends Right ? 1 : 2
    ? true
    : false;

declare function expectType<Condition extends true>(): void;

const inner = objectExpr`{ value: ${capture("value")} }`;
const pattern = call`configure(
  ${capture.node("argument", inner)},
  ${capture.expression("expression")},
  ${capture.objectLike("config")},
  ${capture.optional("fallback")}
)`;

type Captures = PatternCaptures<typeof pattern>;

expectType<Equal<keyof Captures, "argument" | "value" | "expression" | "config" | "fallback">>();
expectType<Equal<Captures["argument"], NodeCapture>>();
expectType<Equal<Captures["value"], ExpressionCapture>>();
expectType<Equal<Captures["expression"], ExpressionCapture>>();
expectType<Equal<Captures["config"], ObjectLikeCapture>>();
expectType<Equal<Captures["fallback"], OptionalCapture<ExpressionCapture>>>();

codemod("type-contract", ({ files }) => {
  files
    .ts()
    .find(pattern)
    .where(({ configure, argument, value, expression, config, fallback }) => {
      expectType<Equal<typeof configure, any>>();
      expectType<Equal<typeof argument, NodeCapture>>();
      expectType<Equal<typeof value, ExpressionCapture>>();
      expectType<Equal<typeof expression, ExpressionCapture>>();
      expectType<Equal<typeof config, ObjectLikeCapture>>();
      expectType<Equal<typeof fallback, OptionalCapture<ExpressionCapture>>>();
      return true;
    })
    .edit(({ argument, value, expression, config, fallback, diagnostic }) => {
      expectType<Equal<typeof argument, NodeCapture>>();
      expectType<Equal<typeof value, ExpressionCapture>>();
      expectType<Equal<typeof expression, ExpressionCapture>>();
      expectType<Equal<typeof config, ObjectLikeCapture>>();
      expectType<Equal<typeof fallback, OptionalCapture<ExpressionCapture>>>();

      object(argument);
      object(value);
      object(expression);
      object(config);
      diagnostic({
        code: "path.missing",
        severity: "skipped",
        message: "missing",
        confidence: "safe",
      });

      // @ts-expect-error Optional captures must be unwrapped before use.
      object(fallback);
    });

  files
    .ts()
    .find(pattern)
    .edit((context) => {
      // @ts-expect-error Only captures declared by the pattern are available.
      void context.missing;
      // @ts-expect-error Semantic bindings from where() are not edit captures.
      void context.configure;
    });
});

// @ts-expect-error Template substitutions must be pattern parts.
expr`${"not-a-pattern-part"}`;

// @ts-expect-error A nested node capture requires a pattern.
capture.node("node", capture("not-a-pattern"));

// @ts-expect-error Capture descriptors are not runtime capture values.
object(capture.objectLike("config"));
