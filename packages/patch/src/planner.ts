import { getCaptureRuntime, type AstAdapter, type SourceIndex } from "@comorph/ast";
import type {
  EditCommand,
  ObjectPathSegment,
  ObjectPathTrace,
  RemoveObjectPropertyCommand,
  SetObjectPropertyCommand,
} from "@comorph/edit";
import type { Diagnostic, PatchRange, SourceFile, Span } from "@comorph/types";
import type { SourcePatch } from "./patch.js";

export interface PatchPlannerContext<RawNode = unknown> {
  sourceFile: SourceFile<RawNode>;
  adapter: AstAdapter<RawNode>;
  sourceIndex: SourceIndex;
}

export interface PatchPlan {
  patches: SourcePatch[];
  diagnostics: Diagnostic[];
}

export function planPatches<RawNode>(
  context: PatchPlannerContext<RawNode>,
  commands: readonly EditCommand[],
): PatchPlan {
  const patches: SourcePatch[] = [];
  const diagnostics: Diagnostic[] = [];
  const consumed = new Set<EditCommand>();
  const removals = commands.filter(
    (command): command is RemoveObjectPropertyCommand => command.kind === "object.remove-property",
  );
  const sets = commands.filter(
    (command): command is SetObjectPropertyCommand => command.kind === "object.set-property",
  );
  for (const removal of removals) {
    if (
      removals.some(
        (parent) =>
          parent !== removal &&
          parent.target === removal.target &&
          removal.path.startsWith(`${parent.path}.`),
      )
    ) {
      consumed.add(removal);
    }
  }

  for (const set of sets) {
    if (set.existingTrace !== undefined) {
      const last = set.existingTrace.segments.at(-1);
      if (last === undefined) {
        diagnostics.push(missingSpanDiagnostic(context.sourceFile.path, set.path));
        continue;
      }
      const range = nodeRange(context, last.value);
      const replacement = serializeValue(context, set.value);
      if (range === undefined || replacement === undefined) {
        diagnostics.push(missingSpanDiagnostic(context.sourceFile.path, set.path));
        continue;
      }
      patches.push({ range, replacement });
      consumed.add(set);
      continue;
    }

    const paired = removals.find((remove) => {
      if (remove.trace === undefined || consumed.has(remove)) return false;
      const effective =
        remove.trace.segments.at(-1)?.object === set.targetObject
          ? remove.trace.segments.at(-1)
          : effectiveRemoval(context.adapter, remove.trace);
      return (
        effective !== undefined &&
        effective.object === set.targetObject &&
        set.insert === "preserve-order"
      );
    });

    if (paired?.trace !== undefined) {
      const effective =
        paired.trace.segments.at(-1)?.object === set.targetObject
          ? paired.trace.segments.at(-1)
          : effectiveRemoval(context.adapter, paired.trace);
      const range = effective === undefined ? undefined : nodeRange(context, effective.property);
      const value = serializeValue(context, set.value);
      if (range === undefined || value === undefined) {
        diagnostics.push(missingSpanDiagnostic(context.sourceFile.path, set.path));
        continue;
      }
      const contextRange =
        effective === undefined ? range : (propertyContextRange(context, effective) ?? range);
      if (containsComment(context.sourceIndex.text(contextRange))) {
        diagnostics.push(commentDiagnostic(context.sourceFile.path, contextRange));
        continue;
      }
      patches.push({
        range,
        replacement: `${formatPropertyKey(lastPathSegment(set.path))}: ${value}`,
      });
      consumed.add(paired);
      consumed.add(set);
    }
  }

  for (const set of sets) {
    if (consumed.has(set) || set.existingTrace !== undefined) continue;
    const group = sets.filter(
      (candidate) =>
        !consumed.has(candidate) &&
        candidate.existingTrace === undefined &&
        candidate.target === set.target &&
        candidate.targetObject === set.targetObject &&
        candidate.insert === set.insert,
    );
    if (group.length < 2) continue;
    const patch = insertionPatchMany(context, group);
    if (patch === undefined) {
      diagnostics.push(missingSpanDiagnostic(context.sourceFile.path, set.path));
    } else if (containsComment(context.sourceIndex.text(patch.range))) {
      diagnostics.push(commentDiagnostic(context.sourceFile.path, patch.range));
    } else {
      patches.push(patch);
    }
    for (const command of group) consumed.add(command);
  }

  for (const removal of removals) {
    if (consumed.has(removal) || removal.trace === undefined) continue;
    const effective = effectiveRemoval(context.adapter, removal.trace);
    if (effective === undefined) continue;
    const group = removals.filter((candidate) => {
      if (consumed.has(candidate) || candidate.trace === undefined) return false;
      return effectiveRemoval(context.adapter, candidate.trace)?.object === effective.object;
    });
    if (group.length < 2) continue;
    const segments = group
      .map((candidate) => effectiveRemoval(context.adapter, candidate.trace!))
      .filter((segment): segment is ObjectPathSegment => segment !== undefined);
    const removalPlan = removalPatchMany(context, effective.object, segments);
    if (removalPlan === undefined) {
      diagnostics.push(missingSpanDiagnostic(context.sourceFile.path, removal.path));
    } else if (
      removalPlan.sensitiveRanges.some((range) => containsComment(context.sourceIndex.text(range)))
    ) {
      const range = removalPlan.sensitiveRanges.find((candidate) =>
        containsComment(context.sourceIndex.text(candidate)),
      )!;
      diagnostics.push(commentDiagnostic(context.sourceFile.path, range));
    } else {
      patches.push(removalPlan.patch);
    }
    for (const command of group) consumed.add(command);
  }

  for (const command of commands) {
    if (consumed.has(command)) continue;

    if (command.kind === "source.replace") {
      if (
        command.range.start < command.range.end &&
        containsComment(context.sourceIndex.text(command.range))
      ) {
        diagnostics.push(commentDiagnostic(context.sourceFile.path, command.range));
      } else {
        patches.push({
          range: command.range,
          replacement: command.replacement,
        });
      }
      continue;
    }

    if (command.kind === "object.remove-property") {
      if (command.trace === undefined) {
        diagnostics.push(missingSpanDiagnostic(context.sourceFile.path, command.path));
        continue;
      }
      const effective = effectiveRemoval(context.adapter, command.trace);
      const patch = effective === undefined ? undefined : removalPatch(context, effective);
      if (patch === undefined) {
        diagnostics.push(missingSpanDiagnostic(context.sourceFile.path, command.path));
      } else {
        const contextRange =
          effective === undefined
            ? patch.range
            : (propertyContextRange(context, effective) ?? patch.range);
        if (containsComment(context.sourceIndex.text(contextRange))) {
          diagnostics.push(commentDiagnostic(context.sourceFile.path, contextRange));
        } else {
          patches.push(patch);
        }
      }
      continue;
    }

    if (command.kind === "object.set-property") {
      const patch = insertionPatch(context, command);
      if (patch === undefined) {
        diagnostics.push(missingSpanDiagnostic(context.sourceFile.path, command.path));
      } else if (containsComment(context.sourceIndex.text(patch.range))) {
        diagnostics.push(commentDiagnostic(context.sourceFile.path, patch.range));
      } else {
        patches.push(patch);
      }
      continue;
    }

    if (command.kind === "node.replace") {
      const range = command.range ?? captureRange(command.target);
      const replacement = serializeValue(context, command.value);
      if (range === undefined || replacement === undefined) {
        diagnostics.push(missingSpanDiagnostic(context.sourceFile.path, "node replacement"));
      } else if (containsComment(context.sourceIndex.text(range))) {
        diagnostics.push(commentDiagnostic(context.sourceFile.path, range));
      } else {
        patches.push({ range, replacement });
      }
      continue;
    }

    if (command.kind === "node.insert-before" || command.kind === "node.insert-after") {
      const targetRange = command.range ?? captureRange(command.target);
      const value = serializeValue(context, command.value);
      if (targetRange === undefined || value === undefined) {
        diagnostics.push(missingSpanDiagnostic(context.sourceFile.path, "node insertion"));
      } else {
        const before = command.kind === "node.insert-before";
        const offset = before ? targetRange.start : targetRange.end;
        patches.push({
          range: { start: offset, end: offset },
          replacement: insertionText(command.target, value, before),
        });
      }
      continue;
    }

    if (command.kind === "node.remove") {
      const range = command.range ?? captureRange(command.target);
      if (range === undefined) {
        diagnostics.push(missingSpanDiagnostic(context.sourceFile.path, "node removal"));
      } else if (containsComment(context.sourceIndex.text(range))) {
        diagnostics.push(commentDiagnostic(context.sourceFile.path, range));
      } else {
        patches.push({ range, replacement: "" });
      }
    }
  }

  if (diagnostics.length > 0) return { patches: [], diagnostics };
  return {
    patches: consolidateObjectSubtreePatches(context, commands, deduplicatePatches(patches)),
    diagnostics,
  };
}

function consolidateObjectSubtreePatches<RawNode>(
  context: PatchPlannerContext<RawNode>,
  commands: readonly EditCommand[],
  patches: readonly SourcePatch[],
): SourcePatch[] {
  let result = [...patches];
  const roots = new Map<string, PatchRange>();

  for (const command of commands) {
    if (command.kind !== "object.remove-property" && command.kind !== "object.set-property") {
      continue;
    }
    const tracedRoot =
      command.kind === "object.remove-property"
        ? command.trace?.rootObject
        : command.existingTrace?.rootObject;
    const target = command.target as { raw?: () => unknown };
    const rawTarget = typeof target?.raw === "function" ? target.raw() : undefined;
    const root =
      tracedRoot ??
      (rawTarget !== undefined && context.adapter.isObjectExpression(rawTarget as RawNode)
        ? rawTarget
        : undefined);
    if (root === undefined) continue;
    const range = nodeRange(context, root);
    if (range !== undefined) roots.set(`${range.start}:${range.end}`, range);
  }

  const ranges = [...roots.values()].sort(
    (left, right) => right.end - right.start - (left.end - left.start),
  );
  for (const root of ranges) {
    const contained = result.filter(
      (patch) => patch.range.start >= root.start && patch.range.end <= root.end,
    );
    if (contained.length < 2 || hasPatchOverlap(contained)) continue;
    let replacement = context.sourceIndex.text(root);
    for (const patch of [...contained].sort(
      (left, right) => right.range.start - left.range.start,
    )) {
      const start = patch.range.start - root.start;
      const end = patch.range.end - root.start;
      replacement = replacement.slice(0, start) + patch.replacement + replacement.slice(end);
    }
    const containedSet = new Set(contained);
    result = [...result.filter((patch) => !containedSet.has(patch)), { range: root, replacement }];
  }
  return result;
}

function hasPatchOverlap(patches: readonly SourcePatch[]): boolean {
  const sorted = [...patches].sort(
    (left, right) => left.range.start - right.range.start || left.range.end - right.range.end,
  );
  return sorted.some((patch, index) => {
    const previous = sorted[index - 1];
    return previous !== undefined && patch.range.start < previous.range.end;
  });
}

function deduplicatePatches(patches: readonly SourcePatch[]): SourcePatch[] {
  const seen = new Set<string>();
  return patches.filter((patch) => {
    const key = `${patch.range.start}:${patch.range.end}:${patch.replacement}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function propertyContextRange<RawNode>(
  context: PatchPlannerContext<RawNode>,
  segment: ObjectPathSegment,
): PatchRange | undefined {
  const members = context.adapter.objectMembers(segment.object as RawNode);
  const index = members.findIndex((member) => member.node === segment.property);
  const property = nodeRange(context, segment.property);
  if (index < 0 || property === undefined) return undefined;

  const previous = members[index - 1];
  if (previous !== undefined) {
    const previousRange = nodeRange(context, previous.node);
    return previousRange === undefined
      ? undefined
      : { start: previousRange.end, end: property.end };
  }

  const objectRange = nodeRange(context, segment.object);
  return objectRange === undefined
    ? undefined
    : { start: objectRange.start + 1, end: property.end };
}

function effectiveRemoval<RawNode>(
  adapter: AstAdapter<RawNode>,
  trace: ObjectPathTrace,
): ObjectPathSegment | undefined {
  let index = trace.segments.length - 1;
  let effective = trace.segments[index];

  while (effective !== undefined && index > 0) {
    if (adapter.objectMembers(effective.object as RawNode).length !== 1) break;
    index -= 1;
    effective = trace.segments[index];
  }
  return effective;
}

function removalPatch<RawNode>(
  context: PatchPlannerContext<RawNode>,
  segment: ObjectPathSegment,
): SourcePatch | undefined {
  const members = context.adapter.objectMembers(segment.object as RawNode);
  const index = members.findIndex((member) => member.node === segment.property);
  if (index < 0) return undefined;

  const target = nodeRange(context, segment.property);
  if (target === undefined) return undefined;
  if (members.length === 1) return { range: target, replacement: "" };

  const next = members[index + 1];
  if (next !== undefined) {
    const nextRange = nodeRange(context, next.node);
    if (nextRange === undefined) return undefined;
    return {
      range: { start: target.start, end: nextRange.start },
      replacement: "",
    };
  }

  const previous = members[index - 1];
  if (previous === undefined) return undefined;
  const previousRange = nodeRange(context, previous.node);
  if (previousRange === undefined) return undefined;
  return {
    range: { start: previousRange.end, end: target.end },
    replacement: "",
  };
}

function removalPatchMany<RawNode>(
  context: PatchPlannerContext<RawNode>,
  object: unknown,
  removed: readonly ObjectPathSegment[],
): { patch: SourcePatch; sensitiveRanges: PatchRange[] } | undefined {
  const objectRange = nodeRange(context, object);
  if (objectRange === undefined) return undefined;
  const members = context.adapter.objectMembers(object as RawNode);
  const removedNodes = new Set(removed.map((segment) => segment.property));
  const memberRanges: PatchRange[] = [];
  for (const member of members) {
    const range = nodeRange(context, member.node);
    if (range === undefined) return undefined;
    memberRanges.push(range);
  }
  const removedIndexes = members
    .map((member, index) => (removedNodes.has(member.node) ? index : -1))
    .filter((index) => index >= 0);
  if (removedIndexes.length === 0) {
    return {
      patch: { range: objectRange, replacement: context.sourceIndex.text(objectRange) },
      sensitiveRanges: [],
    };
  }

  const runs: { first: number; last: number }[] = [];
  for (const index of removedIndexes) {
    const previous = runs.at(-1);
    if (previous !== undefined && index === previous.last + 1) previous.last = index;
    else runs.push({ first: index, last: index });
  }

  const deletions: PatchRange[] = [];
  for (const run of runs) {
    const first = memberRanges[run.first];
    const last = memberRanges[run.last];
    if (first === undefined || last === undefined) return undefined;
    const nextIndex = members.findIndex(
      (member, index) => index > run.last && !removedNodes.has(member.node),
    );
    if (nextIndex >= 0) {
      const next = memberRanges[nextIndex];
      if (next === undefined) return undefined;
      const gap = context.sourceIndex.text({ start: last.end, end: next.start });
      const delimiter = /^,\s*/.exec(gap)?.[0] ?? "";
      deletions.push({ start: first.start, end: last.end + delimiter.length });
      continue;
    }

    const previousIndex = members
      .map((member, index) => ({ member, index }))
      .filter(({ member, index }) => index < run.first && !removedNodes.has(member.node))
      .at(-1)?.index;
    if (previousIndex !== undefined) {
      const previous = memberRanges[previousIndex];
      if (previous === undefined) return undefined;
      const gap = context.sourceIndex.text({ start: previous.end, end: first.start });
      const comma = gap.indexOf(",");
      deletions.push({
        start: comma < 0 ? first.start : previous.end + comma,
        end: last.end,
      });
    } else {
      deletions.push({ start: first.start, end: last.end });
    }
  }

  let replacement = context.sourceIndex.text(objectRange);
  for (const deletion of [...deletions].sort((left, right) => right.start - left.start)) {
    const start = deletion.start - objectRange.start;
    const end = deletion.end - objectRange.start;
    replacement = replacement.slice(0, start) + replacement.slice(end);
  }
  return {
    patch: { range: objectRange, replacement },
    sensitiveRanges: deletions,
  };
}

function insertionPatch<RawNode>(
  context: PatchPlannerContext<RawNode>,
  command: SetObjectPropertyCommand,
): SourcePatch | undefined {
  return insertionPatchMany(context, [command]);
}

function insertionPatchMany<RawNode>(
  context: PatchPlannerContext<RawNode>,
  commands: readonly SetObjectPropertyCommand[],
): SourcePatch | undefined {
  const command = commands[0];
  if (command === undefined) return undefined;
  const objectNode = command.targetObject as RawNode | undefined;
  if (objectNode === undefined || !context.adapter.isObjectExpression(objectNode)) {
    return undefined;
  }
  const objectRange = nodeRange(context, objectNode);
  if (objectRange === undefined) return undefined;
  const properties = propertySources(context, commands);
  if (properties === undefined) return undefined;
  const property = properties.join(", ");
  const members = context.adapter.objectMembers(objectNode);
  const open = objectRange.start;
  const close = objectRange.end - 1;
  const objectText = context.sourceIndex.text(objectRange);
  const multiline = objectText.includes("\n");

  if (members.length === 0) {
    const range = { start: open + 1, end: close };
    if (!multiline) return { range, replacement: ` ${property} ` };
    const closingIndent = indentationAt(context.sourceIndex, close);
    return {
      range,
      replacement: `\n${closingIndent}  ${property}\n${closingIndent}`,
    };
  }

  if (command.insert === "first") {
    const first = members[0];
    if (first === undefined) return undefined;
    const firstRange = nodeRange(context, first.node);
    if (firstRange === undefined) return undefined;
    return {
      range: { start: firstRange.start, end: firstRange.start },
      replacement: multiline
        ? `${properties.join(`,\n${indentationAt(context.sourceIndex, firstRange.start)}`)},\n${indentationAt(context.sourceIndex, firstRange.start)}`
        : `${property}, `,
    };
  }

  const last = members.at(-1);
  if (last === undefined) return undefined;
  const lastRange = nodeRange(context, last.node);
  if (lastRange === undefined) return undefined;
  const tailRange = { start: lastRange.end, end: close };
  const tail = context.sourceIndex.text(tailRange);
  const hadTrailingComma = /^\s*,/.test(tail);

  if (!multiline) {
    const closingSpace = /\s$/.test(tail) ? " " : "";
    return {
      range: tailRange,
      replacement: `, ${property}${hadTrailingComma ? "," : ""}${closingSpace}`,
    };
  }

  const memberIndent = indentationAt(context.sourceIndex, lastRange.start);
  const closingIndent = indentationAt(context.sourceIndex, close);
  return {
    range: tailRange,
    replacement:
      `,\n${memberIndent}${properties.join(`,\n${memberIndent}`)}${hadTrailingComma ? "," : ""}` +
      `\n${closingIndent}`,
  };
}

interface PropertyTree {
  readonly children: Map<string, PropertyTree>;
  value?: string;
}

function propertySources<RawNode>(
  context: PatchPlannerContext<RawNode>,
  commands: readonly SetObjectPropertyCommand[],
): string[] | undefined {
  const root: PropertyTree = { children: new Map() };
  for (const command of commands) {
    const path = command.propertyPath ?? [lastPathSegment(command.path)];
    const value = serializeValue(context, command.value);
    if (path.length === 0 || value === undefined) return undefined;
    insertPropertyPath(root, path, value);
  }
  return renderTreeProperties(root);
}

function insertPropertyPath(tree: PropertyTree, path: readonly string[], value: string): void {
  let current = tree;
  for (const segment of path) {
    let child = current.children.get(segment);
    if (child === undefined) {
      child = { children: new Map() };
      current.children.set(segment, child);
    }
    current = child;
  }
  current.value = value;
  current.children.clear();
}

function renderTreeProperties(tree: PropertyTree): string[] {
  return [...tree.children.entries()].map(([key, child]) => {
    const value = child.value ?? `{ ${renderTreeProperties(child).join(", ")} }`;
    return `${formatPropertyKey(key)}: ${value}`;
  });
}

function serializeValue<RawNode>(
  context: PatchPlannerContext<RawNode>,
  value: unknown,
): string | undefined {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);

  if (typeof value === "object" && value !== null) {
    const template = value as {
      nodeInputBrand?: unknown;
      source?: unknown;
    };
    if (template.nodeInputBrand === "template" && typeof template.source === "string") {
      return template.source;
    }

    const taken = value as { valueForAssignment?: () => unknown };
    if (typeof taken.valueForAssignment === "function") {
      return serializeValue(context, taken.valueForAssignment());
    }

    const capture = value as {
      span?: () => Span | undefined;
      raw?: () => unknown;
    };
    if (typeof capture.span === "function") {
      const runtime = getCaptureRuntime<unknown>(value);
      const span = capture.span();
      if (runtime !== undefined && span !== undefined) {
        try {
          return runtime.sourceIndex.text(runtime.sourceIndex.toPatchRange(span));
        } catch {
          return undefined;
        }
      }
      if (span !== undefined && typeof capture.raw === "function") {
        try {
          const range = context.sourceIndex.toPatchRange(span);
          return context.sourceIndex.text(range);
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

function insertionText(target: unknown, value: string, before: boolean): string {
  if (typeof target !== "object" || target === null) return value;
  const kind = (target as { kind?: () => string }).kind?.();
  const statementLike =
    kind?.endsWith("Statement") === true || kind?.endsWith("Declaration") === true;
  if (!statementLike) return value;
  return before ? `${value}\n` : `\n${value}`;
}

function captureRange(target: unknown): PatchRange | undefined {
  if (typeof target !== "object" || target === null) return undefined;
  const capture = target as { span?: () => Span | undefined };
  const runtime = getCaptureRuntime<unknown>(target);
  try {
    const span = capture.span?.();
    return runtime !== undefined && span !== undefined
      ? runtime.sourceIndex.toPatchRange(span)
      : undefined;
  } catch {
    return undefined;
  }
}

export function tryNodeRange<RawNode>(
  context: PatchPlannerContext<RawNode>,
  node: unknown,
): PatchRange | undefined {
  try {
    const span = context.adapter.span(node as RawNode);
    return span === undefined ? undefined : context.sourceIndex.toPatchRange(span);
  } catch {
    return undefined;
  }
}

const nodeRange = tryNodeRange;

function indentationAt(index: SourceIndex, offset: number): string {
  return index.text({ start: index.lineStart(offset), end: offset });
}

function formatPropertyKey(key: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
}

function lastPathSegment(path: string): string {
  return path.split(".").at(-1) ?? path;
}

function containsComment(source: string): boolean {
  return source.includes("//") || source.includes("/*");
}

function missingSpanDiagnostic(file: string, subject: string): Diagnostic {
  return {
    code: "patch.missing-span",
    severity: "review",
    file,
    message: `A source span is missing for ${subject}; no changes were applied.`,
    confidence: "needs-review",
  };
}

function commentDiagnostic(file: string, range: PatchRange): Diagnostic {
  return {
    code: "patch.comment-sensitive",
    severity: "review",
    file,
    range,
    message: "The edit touches a comment-sensitive range; no changes were applied.",
    confidence: "needs-review",
  };
}
