export type OffsetUnit = "utf8-byte" | "utf16-code-unit";

export interface Span {
  start: number;
  end: number;
  unit: OffsetUnit;
}

export interface PatchRange {
  start: number;
  end: number;
}
