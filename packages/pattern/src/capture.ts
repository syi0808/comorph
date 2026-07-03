import type {
  ArgumentListCapture,
  BodyCapture,
  Capture,
  DeclarationCapture,
  ExpressionCapture,
  ExportSpecifiersCapture,
  IdentifierCapture,
  ImportSpecifiersCapture,
  JsxPropsCapture,
  LiteralCapture,
  NodeCapture,
  NodeListCapture,
  ObjectLikeCapture,
  OptionalCapture,
  ParamListCapture,
  Pattern,
  ReferenceCapture,
  ReferenceCaptureOptions,
  StatementCapture,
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

    node<Name extends string, P extends Pattern | undefined = undefined>(
      name: Name,
      pattern?: P,
    ): Capture<Name, NodeCapture, P extends Pattern ? P["captures"] : Record<never, never>> {
      return {
        kind: "capture",
        name,
        captureType: "node",
        ...(pattern === undefined ? {} : { innerPattern: pattern }),
      } as Capture<Name, NodeCapture, P extends Pattern ? P["captures"] : Record<never, never>>;
    },

    statement<Name extends string>(name: Name): Capture<Name, StatementCapture> {
      return createCapture<Name, StatementCapture>(name, "statement");
    },

    declaration<Name extends string>(name: Name): Capture<Name, DeclarationCapture> {
      return createCapture<Name, DeclarationCapture>(name, "declaration");
    },

    identifier<Name extends string>(name: Name): Capture<Name, IdentifierCapture> {
      return createCapture<Name, IdentifierCapture>(name, "identifier");
    },

    literal<Name extends string>(name: Name): Capture<Name, LiteralCapture> {
      return createCapture<Name, LiteralCapture>(name, "literal");
    },

    objectLike<Name extends string>(name: Name): Capture<Name, ObjectLikeCapture> {
      return createCapture<Name, ObjectLikeCapture>(name, "object-like");
    },

    params<Name extends string>(name: Name): Capture<Name, ParamListCapture> {
      return createCapture<Name, ParamListCapture>(name, "params");
    },

    args<Name extends string>(name: Name): Capture<Name, ArgumentListCapture> {
      return createCapture<Name, ArgumentListCapture>(name, "args");
    },

    elements<Name extends string>(name: Name): Capture<Name, NodeListCapture> {
      return createCapture<Name, NodeListCapture>(name, "many");
    },

    body<Name extends string>(name: Name): Capture<Name, BodyCapture> {
      return createCapture<Name, BodyCapture>(name, "body");
    },

    props<Name extends string>(name: Name): Capture<Name, JsxPropsCapture> {
      return createCapture<Name, JsxPropsCapture>(name, "props");
    },

    imports<Name extends string>(name: Name): Capture<Name, ImportSpecifiersCapture> {
      return createCapture<Name, ImportSpecifiersCapture>(name, "imports");
    },

    exports<Name extends string>(name: Name): Capture<Name, ExportSpecifiersCapture> {
      return createCapture<Name, ExportSpecifiersCapture>(name, "exports");
    },

    optional<Name extends string, T = ExpressionCapture>(
      name: Name,
      inner?: Capture<string, T>,
    ): Capture<Name, OptionalCapture<T>> {
      return {
        kind: "capture",
        name,
        captureType: "optional",
        ...(inner === undefined ? {} : { innerCapture: inner }),
      } as Capture<Name, OptionalCapture<T>>;
    },

    many<Name extends string, T = ExpressionCapture>(
      name: Name,
      inner?: Capture<string, T>,
    ): Capture<Name, NodeListCapture<T & NodeCapture>> {
      return {
        kind: "capture",
        name,
        captureType: "many",
        ...(inner === undefined ? {} : { innerCapture: inner }),
      } as Capture<Name, NodeListCapture<T & NodeCapture>>;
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

    callee<Name extends string>(name: Name): Capture<Name, ReferenceCapture> {
      return capture.reference(name, { kind: "call-callee" });
    },

    jsxTag<Name extends string>(name: Name): Capture<Name, ReferenceCapture> {
      return capture.reference(name, { kind: "identifier" });
    },

    memberObject<Name extends string>(name: Name): Capture<Name, ReferenceCapture> {
      return capture.reference(name, { kind: "member-object" });
    },

    memberProperty<Name extends string>(name: Name): Capture<Name, ReferenceCapture> {
      return capture.reference(name, { kind: "member-property" });
    },

    importSpecifier<Name extends string>(name: Name): Capture<Name, ReferenceCapture> {
      return capture.reference(name, { kind: "import-specifier" });
    },

    exportSpecifier<Name extends string>(name: Name): Capture<Name, ReferenceCapture> {
      return capture.reference(name, { kind: "export-specifier" });
    },
  },
);
