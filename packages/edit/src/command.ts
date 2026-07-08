import type { PatchRange } from "@comorph/types";

export type EditCommand =
  | RemoveObjectPropertyCommand
  | SetObjectPropertyCommand
  | InsertNodeCommand
  | RemoveNodeCommand
  | ReplaceSourceCommand
  | ReplaceNodeCommand;

export interface RemoveObjectPropertyCommand {
  kind: "object.remove-property";
  path: string;
  target: unknown;
  trace?: ObjectPathTrace;
}

export interface SetObjectPropertyCommand {
  kind: "object.set-property";
  path: string;
  propertyPath?: readonly string[];
  value: unknown;
  target: unknown;
  insert: "preserve-order" | "first" | "last";
  targetObject?: unknown;
  existingTrace?: ObjectPathTrace;
}

export interface RemoveNodeCommand {
  kind: "node.remove";
  target: unknown;
  range?: PatchRange;
}

export interface InsertNodeCommand {
  kind: "node.insert-before" | "node.insert-after";
  target: unknown;
  value: unknown;
  range?: PatchRange;
}

export interface ReplaceNodeCommand {
  kind: "node.replace";
  target: unknown;
  value: unknown;
  range?: PatchRange;
}

export interface ReplaceSourceCommand {
  kind: "source.replace";
  range: PatchRange;
  replacement: string;
}

export interface ObjectPathTrace {
  readonly rootObject: unknown;
  readonly segments: readonly ObjectPathSegment[];
}

export interface ObjectPathSegment {
  readonly object: unknown;
  readonly property: unknown;
  readonly value: unknown;
  readonly memberIndex: number;
}
