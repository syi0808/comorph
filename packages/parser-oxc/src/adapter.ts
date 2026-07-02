import type { AstAdapter, ObjectMember } from "@comorph/ast";
import type { Span } from "@comorph/types";

export interface OxcNode {
  type: string;
  start?: number;
  end?: number;
  range?: readonly [number, number];
  [key: string]: unknown;
}

export const oxcAstAdapter: AstAdapter<OxcNode> = {
  name: "oxc",

  kind(node) {
    return node.type;
  },

  span(node): Span | undefined {
    if (Array.isArray(node.range)) {
      return {
        start: Number(node.range[0]),
        end: Number(node.range[1]),
        unit: "utf16-code-unit"
      };
    }
    if (typeof node.start === "number" && typeof node.end === "number") {
      return {
        start: node.start,
        end: node.end,
        unit: "utf16-code-unit"
      };
    }
    const span = node.span as { start?: unknown; end?: unknown } | undefined;
    if (typeof span?.start === "number" && typeof span.end === "number") {
      return {
        start: span.start,
        end: span.end,
        unit: "utf8-byte"
      };
    }
    return undefined;
  },

  *children(node) {
    for (const [key, value] of Object.entries(node)) {
      if (NON_CHILD_KEYS.has(key)) continue;
      if (isNode(value)) {
        yield value;
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (isNode(item)) yield item;
        }
      }
    }
  },

  shallowEqual(left, right) {
    for (const key of SHALLOW_SCALAR_KEYS) {
      if (left[key] !== right[key]) return false;
    }
    return true;
  },

  isProgram(node) {
    return node.type === "Program";
  },

  isIdentifier(node) {
    return node.type === "Identifier";
  },

  identifierName(node) {
    return node.type === "Identifier" && typeof node.name === "string"
      ? node.name
      : undefined;
  },

  isLiteral(node) {
    return LITERAL_TYPES.has(node.type);
  },

  literalValue(node) {
    if (!LITERAL_TYPES.has(node.type)) return undefined;
    const value = node.value;
    return value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
      ? value
      : undefined;
  },

  isStringLiteral(node) {
    return (
      LITERAL_TYPES.has(node.type) &&
      typeof node.value === "string"
    );
  },

  stringLiteralValue(node) {
    return LITERAL_TYPES.has(node.type) && typeof node.value === "string"
      ? node.value
      : undefined;
  },

  isObjectExpression(node) {
    return node.type === "ObjectExpression";
  },

  objectMembers(node): readonly ObjectMember<OxcNode>[] {
    if (node.type !== "ObjectExpression" || !Array.isArray(node.properties)) {
      return [];
    }
    const members: ObjectMember<OxcNode>[] = [];
    for (const value of node.properties) {
      if (!isNode(value)) continue;
      if (value.type === "SpreadElement") {
        const argument = value.argument;
        if (isNode(argument)) {
          members.push({ kind: "spread", node: value, argument });
        }
        continue;
      }
      const key = value.key;
      const propertyValue = value.value;
      if (!isNode(key) || !isNode(propertyValue)) continue;
      members.push({
        kind: "property",
        node: value,
        key,
        value: propertyValue,
        computed: value.computed === true,
        shorthand: value.shorthand === true
      });
    }
    return members;
  },

  isProperty(node) {
    return node.type === "Property";
  },

  propertyKey(node) {
    return node.type === "Property" && isNode(node.key)
      ? node.key
      : undefined;
  },

  propertyValue(node) {
    return node.type === "Property" && isNode(node.value)
      ? node.value
      : undefined;
  },

  propertyComputed(node) {
    return node.type === "Property" && node.computed === true;
  },

  propertyShorthand(node) {
    return node.type === "Property" && node.shorthand === true;
  },

  isSpreadElement(node) {
    return node.type === "SpreadElement";
  },

  spreadArgument(node) {
    return node.type === "SpreadElement" && isNode(node.argument)
      ? node.argument
      : undefined;
  },

  isCallExpression(node) {
    return node.type === "CallExpression";
  },

  callCallee(node) {
    return node.type === "CallExpression" && isNode(node.callee)
      ? node.callee
      : undefined;
  },

  callArguments(node) {
    return node.type === "CallExpression" && Array.isArray(node.arguments)
      ? node.arguments.filter(isNode)
      : [];
  },

  isMemberExpression(node) {
    return node.type === "MemberExpression";
  },

  memberObject(node) {
    return node.type === "MemberExpression" && isNode(node.object)
      ? node.object
      : undefined;
  },

  memberProperty(node) {
    return node.type === "MemberExpression" && isNode(node.property)
      ? node.property
      : undefined;
  },

  memberComputed(node) {
    return node.type === "MemberExpression" && node.computed === true;
  },

  isImportDeclaration(node) {
    return node.type === "ImportDeclaration";
  },

  importSource(node) {
    if (node.type !== "ImportDeclaration" || !isNode(node.source)) {
      return undefined;
    }
    return typeof node.source.value === "string" ? node.source.value : undefined;
  },

  importSpecifiers(node) {
    return node.type === "ImportDeclaration" && Array.isArray(node.specifiers)
      ? node.specifiers.filter(isNode)
      : [];
  },

  importSpecifierKind(node) {
    if (node.type === "ImportDefaultSpecifier") return "default";
    if (node.type === "ImportNamespaceSpecifier") return "namespace";
    if (node.type === "ImportSpecifier") return "named";
    return undefined;
  },

  importSpecifierImportedName(node) {
    if (node.type !== "ImportSpecifier" || !isNode(node.imported)) {
      return undefined;
    }
    return identifierOrLiteralName(node.imported);
  },

  importSpecifierLocalName(node) {
    if (
      !IMPORT_SPECIFIER_TYPES.has(node.type) ||
      !isNode(node.local)
    ) {
      return undefined;
    }
    return typeof node.local.name === "string" ? node.local.name : undefined;
  },

  scopeBindings(node) {
    if (node.type === "Program" || node.type === "BlockStatement") {
      if (!Array.isArray(node.body)) return [];
      return node.body.flatMap(statementBindingNames);
    }

    if (FUNCTION_TYPES.has(node.type)) {
      const names = Array.isArray(node.params)
        ? node.params.flatMap(bindingNames)
        : [];
      if (
        node.type !== "FunctionDeclaration" &&
        isNode(node.id)
      ) {
        names.push(...bindingNames(node.id));
      }
      return names;
    }

    if (node.type === "CatchClause") {
      return isNode(node.param) ? bindingNames(node.param) : [];
    }

    return undefined;
  }
};

const NON_CHILD_KEYS = new Set([
  "type",
  "start",
  "end",
  "range",
  "loc",
  "raw",
  "name",
  "comments",
  "tokens"
]);

const SHALLOW_SCALAR_KEYS = [
  "operator",
  "kind",
  "computed",
  "optional",
  "prefix",
  "method",
  "generator",
  "async"
] as const;

const LITERAL_TYPES = new Set([
  "Literal",
  "StringLiteral",
  "NumericLiteral",
  "BooleanLiteral",
  "NullLiteral",
  "BigIntLiteral",
  "RegExpLiteral"
]);

const IMPORT_SPECIFIER_TYPES = new Set([
  "ImportDefaultSpecifier",
  "ImportNamespaceSpecifier",
  "ImportSpecifier"
]);

const FUNCTION_TYPES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression"
]);

function isNode(value: unknown): value is OxcNode {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { type?: unknown }).type === "string"
  );
}

function identifierOrLiteralName(node: OxcNode): string | undefined {
  if (typeof node.name === "string") return node.name;
  return typeof node.value === "string" ? node.value : undefined;
}

function statementBindingNames(node: unknown): string[] {
  if (!isNode(node)) return [];

  if (
    node.type === "FunctionDeclaration" ||
    node.type === "ClassDeclaration"
  ) {
    return isNode(node.id) ? bindingNames(node.id) : [];
  }

  if (node.type !== "VariableDeclaration" || !Array.isArray(node.declarations)) {
    return [];
  }

  return node.declarations.flatMap((declaration) => {
    return isNode(declaration) && isNode(declaration.id)
      ? bindingNames(declaration.id)
      : [];
  });
}

function bindingNames(node: OxcNode): string[] {
  if (node.type === "Identifier") {
    return typeof node.name === "string" ? [node.name] : [];
  }

  if (node.type === "RestElement") {
    return isNode(node.argument) ? bindingNames(node.argument) : [];
  }

  if (node.type === "AssignmentPattern") {
    return isNode(node.left) ? bindingNames(node.left) : [];
  }

  if (node.type === "ArrayPattern" && Array.isArray(node.elements)) {
    return node.elements.flatMap((element) =>
      isNode(element) ? bindingNames(element) : [],
    );
  }

  if (node.type === "ObjectPattern" && Array.isArray(node.properties)) {
    return node.properties.flatMap((property) => {
      if (!isNode(property)) return [];
      if (property.type === "RestElement") return bindingNames(property);
      return isNode(property.value) ? bindingNames(property.value) : [];
    });
  }

  return [];
}
