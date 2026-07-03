import type { SourcePatch } from "./patch.js";
import type { Diagnostic } from "@comorph/types";

export interface PatchValidationResult {
  ok: boolean;
  diagnostics: Diagnostic[];
}

export function validatePatches(
  file: string,
  sourceLength: number,
  patches: readonly SourcePatch[],
): PatchValidationResult {
  const diagnostics: Diagnostic[] = [];
  const sorted = uniquePatches(patches).sort(
    (left, right) => left.range.start - right.range.start || left.range.end - right.range.end,
  );
  let previous: SourcePatch | undefined;

  for (const patch of sorted) {
    if (
      patch.range.start < 0 ||
      patch.range.end < patch.range.start ||
      patch.range.end > sourceLength
    ) {
      diagnostics.push({
        code: "patch.invalid-range",
        severity: "failed",
        file,
        range: patch.range,
        message: "A generated patch is outside the source file range.",
        confidence: "unsafe",
      });
      continue;
    }
    if (
      previous !== undefined &&
      previous.range.end > patch.range.start &&
      previous.range.start < patch.range.end
    ) {
      diagnostics.push({
        code: "patch.overlap",
        severity: "review",
        file,
        range: {
          start: patch.range.start,
          end: Math.max(previous.range.end, patch.range.end),
        },
        message: "Multiple edits target overlapping source ranges; no changes were applied.",
        confidence: "needs-review",
        related: [
          {
            file,
            range: previous.range,
            message: "Overlapping edit starts here.",
          },
        ],
      });
    }
    if (previous === undefined || patch.range.end > previous.range.end) {
      previous = patch;
    }
  }
  return { ok: diagnostics.length === 0, diagnostics };
}

export function applyPatches(source: string, patches: readonly SourcePatch[]): string {
  const sorted = uniquePatches(patches).sort((left, right) => {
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
      throw new RangeError(`Invalid patch range ${patch.range.start}:${patch.range.end}.`);
    }
    if (patch.range.end > previousStart) {
      throw new Error("Overlapping source patches are not allowed.");
    }
    previousStart = patch.range.start;
  }

  let output = source;
  for (const patch of sorted) {
    output = output.slice(0, patch.range.start) + patch.replacement + output.slice(patch.range.end);
  }
  return output;
}

function uniquePatches(patches: readonly SourcePatch[]): SourcePatch[] {
  const seen = new Set<string>();
  return patches.filter((patch) => {
    const key = `${patch.range.start}:${patch.range.end}:${patch.replacement}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
