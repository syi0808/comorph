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
        unit: "utf16-code-unit",
      };
    }
    if (typeof node.start === "number" && typeof node.end === "number") {
      return {
        start: node.start,
        end: node.end,
        unit: "utf16-code-unit",
      };
    }
    const span = node.span as { start?: unknown; end?: unknown } | undefined;
    if (typeof span?.start === "number" && typeof span.end === "number") {
      return {
        start: span.start,
        end: span.end,
        unit: "utf8-byte",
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
    if (
      (left.type === "JSXIdentifier" || left.type === "PrivateIdentifier") &&
      left.name !== right.name
    ) {
      return false;
    }
    if (left.type === "JSXText" && left.value !== right.value) {
      return false;
    }
    if (
      left.type === "TemplateElement" &&
      !equalTemplateValue(
        left.value as { raw?: unknown; cooked?: unknown } | undefined,
        right.value as { raw?: unknown; cooked?: unknown } | undefined,
      )
    ) {
      return false;
    }
    if (left.bigint !== right.bigint) return false;
    if (
      !equalRegExpDescriptor(
        left.regex as { pattern?: unknown; flags?: unknown } | undefined,
        right.regex as { pattern?: unknown; flags?: unknown } | undefined,
      )
    ) {
      return false;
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
    return (node.type === "Identifier" || node.type === "JSXIdentifier") &&
      typeof node.name === "string"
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
    return LITERAL_TYPES.has(node.type) && typeof node.value === "string";
  },

  stringLiteralValue(node) {
    return LITERAL_TYPES.has(node.type) && typeof node.value === "string" ? node.value : undefined;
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
        shorthand: value.shorthand === true,
      });
    }
    return members;
  },

  isProperty(node) {
    return node.type === "Property";
  },

  propertyKey(node) {
    return node.type === "Property" && isNode(node.key) ? node.key : undefined;
  },

  propertyValue(node) {
    return node.type === "Property" && isNode(node.value) ? node.value : undefined;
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
    return node.type === "SpreadElement" && isNode(node.argument) ? node.argument : undefined;
  },

  isArrayExpression(node) {
    return node.type === "ArrayExpression";
  },

  arrayElements(node) {
    return node.type === "ArrayExpression" && Array.isArray(node.elements)
      ? node.elements.filter(isNode)
      : [];
  },

  isCallExpression(node) {
    return node.type === "CallExpression";
  },

  callCallee(node) {
    return node.type === "CallExpression" && isNode(node.callee) ? node.callee : undefined;
  },

  callArguments(node) {
    return node.type === "CallExpression" && Array.isArray(node.arguments)
      ? node.arguments.filter(isNode)
      : [];
  },

  isFunction(node) {
    return FUNCTION_TYPES.has(node.type);
  },

  functionId(node) {
    return FUNCTION_TYPES.has(node.type) && isNode(node.id) ? node.id : undefined;
  },

  functionParams(node) {
    return FUNCTION_TYPES.has(node.type) && Array.isArray(node.params)
      ? node.params.filter(isNode)
      : [];
  },

  functionBody(node) {
    return FUNCTION_TYPES.has(node.type) && isNode(node.body) ? node.body : undefined;
  },

  functionAsync(node) {
    return FUNCTION_TYPES.has(node.type) && node.async === true;
  },

  functionGenerator(node) {
    return FUNCTION_TYPES.has(node.type) && node.generator === true;
  },

  isVariableDeclarator(node) {
    return node.type === "VariableDeclarator";
  },

  variableDeclaratorId(node) {
    return node.type === "VariableDeclarator" && isNode(node.id) ? node.id : undefined;
  },

  variableDeclaratorInit(node) {
    return node.type === "VariableDeclarator" && isNode(node.init) ? node.init : undefined;
  },

  isVariableDeclaration(node) {
    return node.type === "VariableDeclaration";
  },

  variableDeclarationKind(node) {
    if (node.type !== "VariableDeclaration") return undefined;
    return node.kind === "let" || node.kind === "var" ? node.kind : "const";
  },

  variableDeclarators(node) {
    return node.type === "VariableDeclaration" && Array.isArray(node.declarations)
      ? node.declarations.filter(isNode)
      : [];
  },

  isMemberExpression(node) {
    return node.type === "MemberExpression";
  },

  memberObject(node) {
    return node.type === "MemberExpression" && isNode(node.object) ? node.object : undefined;
  },

  memberProperty(node) {
    return node.type === "MemberExpression" && isNode(node.property) ? node.property : undefined;
  },

  memberComputed(node) {
    return node.type === "MemberExpression" && node.computed === true;
  },

  isJsxOpeningElement(node) {
    return node.type === "JSXOpeningElement";
  },

  jsxAttributes(node) {
    return node.type === "JSXOpeningElement" && Array.isArray(node.attributes)
      ? node.attributes.filter(isNode)
      : [];
  },

  isJsxSpreadAttribute(node) {
    return node.type === "JSXSpreadAttribute";
  },

  jsxAttributeName(node) {
    if (node.type !== "JSXAttribute" || !isNode(node.name)) return undefined;
    return node.name.type === "JSXIdentifier" && typeof node.name.name === "string"
      ? node.name.name
      : undefined;
  },

  jsxAttributeValue(node) {
    return node.type === "JSXAttribute" && isNode(node.value) ? node.value : undefined;
  },

  jsxAttributeExpression(node) {
    if (
      node.type !== "JSXExpressionContainer" ||
      !isNode(node.expression) ||
      node.expression.type === "JSXEmptyExpression"
    ) {
      return undefined;
    }
    return node.expression;
  },

  isJsxElement(node) {
    return node.type === "JSXElement";
  },

  jsxChildren(node) {
    return node.type === "JSXElement" && Array.isArray(node.children)
      ? node.children.filter(isNode)
      : [];
  },

  jsxClosingElement(node) {
    return node.type === "JSXElement" && isNode(node.closingElement)
      ? node.closingElement
      : undefined;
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

  importDeclarationKind(node) {
    if (node.type !== "ImportDeclaration") return undefined;
    return node.importKind === "type" ? "type" : "value";
  },

  importSpecifierIsTypeOnly(node) {
    return node.type === "ImportSpecifier" && node.importKind === "type";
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
    if (!IMPORT_SPECIFIER_TYPES.has(node.type) || !isNode(node.local)) {
      return undefined;
    }
    return typeof node.local.name === "string" ? node.local.name : undefined;
  },

  isExportDeclaration(node) {
    return node.type.startsWith("Export");
  },

  exportSource(node) {
    return node.type.startsWith("Export") &&
      isNode(node.source) &&
      typeof node.source.value === "string"
      ? node.source.value
      : undefined;
  },

  exportSpecifiers(node) {
    return node.type.startsWith("Export") && Array.isArray(node.specifiers)
      ? node.specifiers.filter(isNode)
      : [];
  },

  scopeBindings(node) {
    if (node.type === "Program") {
      if (!Array.isArray(node.body)) return [];
      return [
        ...node.body.flatMap((statement) => statementBindingNames(statement, true)),
        ...varBindingIdentifiers(node).flatMap(bindingNames),
      ];
    }

    if (node.type === "BlockStatement") {
      if (!Array.isArray(node.body)) return [];
      return node.body.flatMap((statement) => statementBindingNames(statement, false));
    }

    if (FUNCTION_TYPES.has(node.type)) {
      const names = Array.isArray(node.params) ? node.params.flatMap(bindingNames) : [];
      if (node.type !== "FunctionDeclaration" && isNode(node.id)) {
        names.push(...bindingNames(node.id));
      }
      if (isNode(node.body)) {
        names.push(...varBindingIdentifiers(node.body).flatMap(bindingNames));
      }
      return names;
    }

    if (node.type === "CatchClause") {
      return isNode(node.param) ? bindingNames(node.param) : [];
    }

    return undefined;
  },

  scopeBinding(node, name) {
    if (node.type === "Program" || node.type === "BlockStatement") {
      if (!Array.isArray(node.body)) return undefined;
      for (const statement of node.body) {
        const binding = statementBinding(statement, name, node.type === "Program");
        if (binding !== undefined) return binding;
      }
      if (node.type === "Program") {
        const declaration = findVarBinding(node, name);
        if (declaration !== undefined) return { kind: "var", declaration };
      }
      return undefined;
    }

    if (FUNCTION_TYPES.has(node.type)) {
      if (Array.isArray(node.params)) {
        for (const parameter of node.params) {
          if (!isNode(parameter)) continue;
          const declaration = findBindingIdentifier(parameter, name);
          if (declaration !== undefined) {
            return { kind: "parameter", declaration };
          }
        }
      }
      if (node.type !== "FunctionDeclaration" && isNode(node.id)) {
        const declaration = findBindingIdentifier(node.id, name);
        if (declaration !== undefined) {
          return { kind: "function", declaration };
        }
      }
      if (isNode(node.body)) {
        const declaration = findVarBinding(node.body, name);
        if (declaration !== undefined) return { kind: "var", declaration };
      }
      return undefined;
    }

    if (node.type === "CatchClause" && isNode(node.param)) {
      const declaration = findBindingIdentifier(node.param, name);
      return declaration === undefined ? undefined : { kind: "parameter", declaration };
    }

    return undefined;
  },
};

const NON_CHILD_KEYS = new Set([
  "type",
  "start",
  "end",
  "range",
  "loc",
  "raw",
  "comments",
  "tokens",
]);

const SHALLOW_SCALAR_KEYS = [
  "operator",
  "kind",
  "computed",
  "optional",
  "prefix",
  "method",
  "generator",
  "async",
  "accessibility",
  "readonly",
  "declare",
  "abstract",
  "static",
  "definite",
  "importKind",
  "exportKind",
  "selfClosing",
] as const;

const LITERAL_TYPES = new Set([
  "Literal",
  "StringLiteral",
  "NumericLiteral",
  "BooleanLiteral",
  "NullLiteral",
  "BigIntLiteral",
  "RegExpLiteral",
]);

const IMPORT_SPECIFIER_TYPES = new Set([
  "ImportDefaultSpecifier",
  "ImportNamespaceSpecifier",
  "ImportSpecifier",
]);

const FUNCTION_TYPES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

function isNode(value: unknown): value is OxcNode {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { type?: unknown }).type === "string"
  );
}

function equalRegExpDescriptor(
  left: { pattern?: unknown; flags?: unknown } | undefined,
  right: { pattern?: unknown; flags?: unknown } | undefined,
): boolean {
  if (left === undefined || right === undefined) return left === right;
  return left.pattern === right.pattern && left.flags === right.flags;
}

function equalTemplateValue(
  left: { raw?: unknown; cooked?: unknown } | undefined,
  right: { raw?: unknown; cooked?: unknown } | undefined,
): boolean {
  if (left === undefined || right === undefined) return left === right;
  return left.raw === right.raw && left.cooked === right.cooked;
}

function identifierOrLiteralName(node: OxcNode): string | undefined {
  if (typeof node.name === "string") return node.name;
  return typeof node.value === "string" ? node.value : undefined;
}

function statementBindingNames(node: unknown, includeVar: boolean): string[] {
  if (!isNode(node)) return [];

  if (node.type === "FunctionDeclaration" || node.type === "ClassDeclaration") {
    return isNode(node.id) ? bindingNames(node.id) : [];
  }

  if (
    node.type !== "VariableDeclaration" ||
    (!includeVar && node.kind === "var") ||
    !Array.isArray(node.declarations)
  ) {
    return [];
  }

  return node.declarations.flatMap((declaration) => {
    return isNode(declaration) && isNode(declaration.id) ? bindingNames(declaration.id) : [];
  });
}

function statementBinding(
  value: unknown,
  name: string,
  includeVar: boolean,
): { kind: "const" | "let" | "var" | "function" | "class"; declaration: OxcNode } | undefined {
  if (!isNode(value)) return undefined;
  if (
    (value.type === "FunctionDeclaration" || value.type === "ClassDeclaration") &&
    isNode(value.id)
  ) {
    const declaration = findBindingIdentifier(value.id, name);
    if (declaration !== undefined) {
      return {
        kind: value.type === "FunctionDeclaration" ? "function" : "class",
        declaration,
      };
    }
    return undefined;
  }
  if (
    value.type !== "VariableDeclaration" ||
    (!includeVar && value.kind === "var") ||
    !Array.isArray(value.declarations)
  ) {
    return undefined;
  }
  const kind = value.kind === "let" || value.kind === "var" ? value.kind : "const";
  for (const declarator of value.declarations) {
    if (!isNode(declarator) || !isNode(declarator.id)) continue;
    const declaration = findBindingIdentifier(declarator.id, name);
    if (declaration !== undefined) return { kind, declaration };
  }
  return undefined;
}

function varBindingIdentifiers(root: OxcNode): OxcNode[] {
  const result: OxcNode[] = [];
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) continue;
    if (node !== root && FUNCTION_TYPES.has(node.type)) continue;
    if (
      node.type === "VariableDeclaration" &&
      node.kind === "var" &&
      Array.isArray(node.declarations)
    ) {
      for (const declaration of node.declarations) {
        if (isNode(declaration) && isNode(declaration.id)) {
          result.push(declaration.id);
        }
      }
    }
    for (const [key, value] of Object.entries(node)) {
      if (NON_CHILD_KEYS.has(key)) continue;
      if (isNode(value)) {
        stack.push(value);
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (isNode(item)) stack.push(item);
        }
      }
    }
  }
  return result;
}

function findVarBinding(root: OxcNode, name: string): OxcNode | undefined {
  for (const pattern of varBindingIdentifiers(root)) {
    const declaration = findBindingIdentifier(pattern, name);
    if (declaration !== undefined) return declaration;
  }
  return undefined;
}

function findBindingIdentifier(node: OxcNode, name: string): OxcNode | undefined {
  if (node.type === "Identifier") {
    return node.name === name ? node : undefined;
  }
  if (node.type === "RestElement" && isNode(node.argument)) {
    return findBindingIdentifier(node.argument, name);
  }
  if (node.type === "AssignmentPattern" && isNode(node.left)) {
    return findBindingIdentifier(node.left, name);
  }
  if (node.type === "ArrayPattern" && Array.isArray(node.elements)) {
    for (const element of node.elements) {
      if (!isNode(element)) continue;
      const found = findBindingIdentifier(element, name);
      if (found !== undefined) return found;
    }
  }
  if (node.type === "ObjectPattern" && Array.isArray(node.properties)) {
    for (const property of node.properties) {
      if (!isNode(property)) continue;
      const target =
        property.type === "RestElement"
          ? property
          : isNode(property.value)
            ? property.value
            : undefined;
      if (target === undefined) continue;
      const found = findBindingIdentifier(target, name);
      if (found !== undefined) return found;
    }
  }
  return undefined;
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
    return node.elements.flatMap((element) => (isNode(element) ? bindingNames(element) : []));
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
