export type ObjectPathInput = string | readonly string[];

export function parseObjectPath(path: ObjectPathInput): readonly string[] {
  const segments = typeof path === "string" ? path.split(".") : [...path];
  if (segments.length === 0 || segments.some((segment) => segment.length === 0)) {
    throw new TypeError("Object paths must contain non-empty segments.");
  }
  return segments;
}

export function stringifyObjectPath(path: ObjectPathInput): string {
  return parseObjectPath(path).join(".");
}
