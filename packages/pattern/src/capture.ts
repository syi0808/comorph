import type {
  Capture,
  ExpressionCapture,
  NodeCapture,
  ObjectLikeCapture,
  OptionalCapture,
  Pattern,
  ReferenceCapture,
  ReferenceCaptureOptions,
} from "@comorph/types";

function createCapture<Name extends string, Value>(
  name: Name,
  captureType: Capture<Name, Value>["captureType"] = "expression",
): Capture<Name, Value> {
  return { kind: "capture", name, captureType } as Capture<Name, Value>;
}

export const capture = Object.assign(
  function capture<Name extends string>(name: Name): Capture<Name, ExpressionCapture> {
    return createCapture<Name, ExpressionCapture>(name);
  },
  {
    expression<Name extends string>(name: Name): Capture<Name, ExpressionCapture> {
      return createCapture<Name, ExpressionCapture>(name);
    },

    node<Name extends string, P extends Pattern>(
      name: Name,
      pattern: P,
    ): Capture<Name, NodeCapture, P["captures"]> {
      return {
        kind: "capture",
        name,
        captureType: "node",
        innerPattern: pattern,
      } as Capture<Name, NodeCapture, P["captures"]>;
    },

    objectLike<Name extends string>(name: Name): Capture<Name, ObjectLikeCapture> {
      return createCapture<Name, ObjectLikeCapture>(name, "object-like");
    },

    optional<Name extends string>(name: Name): Capture<Name, OptionalCapture<ExpressionCapture>> {
      return createCapture<Name, OptionalCapture<ExpressionCapture>>(name, "optional");
    },

    reference<Name extends string>(
      name: Name,
      options?: ReferenceCaptureOptions,
    ): Capture<Name, ReferenceCapture> {
      return {
        kind: "capture",
        name,
        captureType: "reference",
        ...(options === undefined ? {} : { referenceOptions: options }),
      } as Capture<Name, ReferenceCapture>;
    },
  },
);
