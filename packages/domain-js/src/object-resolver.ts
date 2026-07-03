import type { AstAdapter } from "@comorph/ast";
import type { ObjectPathTrace } from "@comorph/edit";
import type { PathFailureKind, PathOrigin } from "./object-result.js";

export type ResolvePathResult<RawNode> =
  | {
      kind: "found";
      trace: ObjectPathTrace;
      value: RawNode;
      origin: PathOrigin;
    }
  | {
      kind: "failure";
      failure: PathFailureKind;
    };

export function resolveObjectPath<RawNode>(
  adapter: AstAdapter<RawNode>,
  rootObject: RawNode,
  segments: readonly string[],
): ResolvePathResult<RawNode> {
  if (!adapter.isObjectExpression(rootObject)) {
    return { kind: "failure", failure: "unsupported" };
  }

  let objectNode = rootObject;
  const traceSegments: {
    object: RawNode;
    property: RawNode;
    value: RawNode;
    memberIndex: number;
  }[] = [];
  let origin: PathOrigin = { kind: "direct-property" };

  for (let depth = 0; depth < segments.length; depth += 1) {
    const segment = segments[depth];
    if (segment === undefined) {
      return { kind: "failure", failure: "unsupported" };
    }

    const members = adapter.objectMembers(objectNode);
    const matches: {
      node: RawNode;
      value: RawNode;
      index: number;
      computed: boolean;
      shorthand: boolean;
    }[] = [];
    const spreadIndexes: number[] = [];
    let hasDynamicProperty = false;

    for (let index = 0; index < members.length; index += 1) {
      const member = members[index];
      if (member === undefined) continue;
      if (member.kind === "spread") {
        spreadIndexes.push(index);
        continue;
      }

      const key = propertyKey(adapter, member.key, member.computed);
      if (key === undefined) {
        if (member.computed) hasDynamicProperty = true;
        continue;
      }
      if (key === segment) {
        matches.push({
          node: member.node,
          value: member.value,
          index,
          computed: member.computed,
          shorthand: member.shorthand,
        });
      }
    }

    if (matches.length > 1) {
      return { kind: "failure", failure: "ambiguous" };
    }

    const match = matches[0];
    if (match === undefined) {
      if (spreadIndexes.length > 0) {
        return { kind: "failure", failure: "from-spread" };
      }
      if (hasDynamicProperty) {
        return { kind: "failure", failure: "dynamic" };
      }
      return { kind: "failure", failure: "missing" };
    }

    if (spreadIndexes.some((index) => index > match.index)) {
      return { kind: "failure", failure: "overridden-by-spread" };
    }

    traceSegments.push({
      object: objectNode,
      property: match.node,
      value: match.value,
      memberIndex: match.index,
    });

    if (match.shorthand) origin = { kind: "shorthand-property" };
    else if (match.computed) origin = { kind: "static-computed-property" };

    if (depth < segments.length - 1) {
      if (!adapter.isObjectExpression(match.value)) {
        return { kind: "failure", failure: "unsupported" };
      }
      objectNode = match.value;
    }
  }

  const last = traceSegments.at(-1);
  if (last === undefined) return { kind: "failure", failure: "missing" };

  return {
    kind: "found",
    trace: {
      rootObject,
      segments: traceSegments,
    },
    value: last.value,
    origin,
  };
}

export function propertyKey<RawNode>(
  adapter: AstAdapter<RawNode>,
  key: RawNode,
  computed: boolean,
): string | undefined {
  if (adapter.isIdentifier(key) && !computed) {
    return adapter.identifierName(key);
  }
  const value = adapter.literalValue(key);
  return typeof value === "string" || typeof value === "number" ? String(value) : undefined;
}
