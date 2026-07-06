import type { NodeInput, TemplateNode } from "@comorph/types";

export interface ObjectPropertyBuilder {
  readonly kind: "property";
  readonly key: string;
  readonly value: NodeInput;
}

export interface ObjectSpreadBuilder {
  readonly kind: "spread";
  readonly value: NodeInput;
}

export type ObjectValueEntry = ObjectPropertyBuilder | ObjectSpreadBuilder;

export function property(key: string, value: NodeInput): ObjectPropertyBuilder {
  return { kind: "property", key, value };
}

export function spread(value: NodeInput): ObjectSpreadBuilder {
  return { kind: "spread", value };
}

export function objectValue(
  properties: Readonly<Record<string, NodeInput>> | readonly ObjectValueEntry[],
): TemplateNode {
  const entries = Array.isArray(properties)
    ? properties.map((entry) =>
        entry.kind === "spread"
          ? `...${serializeNodeInput(entry.value)}`
          : `${propertyKey(entry.key)}: ${serializeNodeInput(entry.value)}`,
      )
    : Object.entries(properties).map(
        ([key, value]) => `${propertyKey(key)}: ${serializeNodeInput(value)}`,
      );
  return template(`{ ${entries.join(", ")} }`);
}

export function arrayValue(values: readonly NodeInput[]): TemplateNode {
  return template(`[${values.map(serializeNodeInput).join(", ")}]`);
}

export function callValue(callee: string | TemplateNode, args: readonly NodeInput[]): TemplateNode {
  const target = typeof callee === "string" ? identifier(callee).source : callee.source;
  return template(`${target}(${args.map(serializeNodeInput).join(", ")})`);
}

export function identifier(name: string): TemplateNode {
  if (!/^[$_\p{ID_Start}][$_\u200C\u200D\p{ID_Continue}]*$/u.test(name)) {
    throw new TypeError(`Invalid JavaScript identifier: ${name}`);
  }
  return template(name);
}

export function literal(value: string | number | boolean | null): TemplateNode {
  if (value === null) return template("null");
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("JavaScript numeric literals must be finite.");
    }
    return template(String(value));
  }
  return template(JSON.stringify(value));
}

function template(source: string): TemplateNode {
  return { source, nodeInputBrand: "template" };
}

function serializeNodeInput(value: NodeInput): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if ("nodeInputBrand" in value && value.nodeInputBrand === "template") {
    return value.source;
  }
  if ("valueForAssignment" in value) {
    return serializeNodeInput(value.valueForAssignment() as NodeInput);
  }
  return (value as import("@comorph/types").NodeCapture).text();
}

function propertyKey(value: string): string {
  return /^[$_\p{ID_Start}][$_\u200C\u200D\p{ID_Continue}]*$/u.test(value)
    ? value
    : JSON.stringify(value);
}
