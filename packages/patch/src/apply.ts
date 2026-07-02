import type { SourcePatch } from "./patch.js";

export function applyPatches(
  source: string,
  patches: readonly SourcePatch[],
): string {
  const sorted = [...patches].sort((left, right) => {
    if (left.range.start !== right.range.start) {
      return right.range.start - left.range.start;
    }
    return right.range.end - left.range.end;
  });

  let previousStart = source.length;
  for (const patch of sorted) {
    if (
      patch.range.start < 0 ||
      patch.range.end < patch.range.start ||
      patch.range.end > source.length
    ) {
      throw new RangeError(
        `Invalid patch range ${patch.range.start}:${patch.range.end}.`,
      );
    }
    if (patch.range.end > previousStart) {
      throw new Error("Overlapping source patches are not allowed.");
    }
    previousStart = patch.range.start;
  }

  let output = source;
  for (const patch of sorted) {
    output =
      output.slice(0, patch.range.start) +
      patch.replacement +
      output.slice(patch.range.end);
  }
  return output;
}
