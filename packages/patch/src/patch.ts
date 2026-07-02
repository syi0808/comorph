import type { PatchRange } from "@comorph/types";

export interface SourcePatch {
  range: PatchRange;
  replacement: string;
}
