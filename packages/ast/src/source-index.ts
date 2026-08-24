import type { PatchRange, Span } from "@comorph/types";

export interface SourceIndex {
  toPatchRange(span: Span): PatchRange;
  lineStart(offset: number): number;
  lineEnd(offset: number): number;
  text(range: PatchRange): string;
}

export function createSourceIndex(source: string): SourceIndex {
  const utf8ToUtf16 = buildUtf8BoundaryMap(source);

  const assertUtf16Offset = (offset: number): number => {
    if (!Number.isInteger(offset) || offset < 0 || offset > source.length) {
      throw new RangeError(`Invalid UTF-16 source offset: ${offset}.`);
    }
    return offset;
  };

  const convertOffset = (span: Span, offset: number): number => {
    if (span.unit === "utf16-code-unit") return assertUtf16Offset(offset);
    const converted = utf8ToUtf16.get(offset);
    if (converted === undefined) {
      throw new RangeError(`Invalid UTF-8 source boundary: ${offset}.`);
    }
    return converted;
  };

  return {
    toPatchRange(span) {
      const start = convertOffset(span, span.start);
      const end = convertOffset(span, span.end);
      if (start > end) {
        throw new RangeError(`Span start ${span.start} is after end ${span.end}.`);
      }
      return { start, end };
    },

    lineStart(offset) {
      const safeOffset = assertUtf16Offset(offset);
      const newline = source.lastIndexOf("\n", Math.max(0, safeOffset - 1));
      return newline < 0 ? 0 : newline + 1;
    },

    lineEnd(offset) {
      const safeOffset = assertUtf16Offset(offset);
      const newline = source.indexOf("\n", safeOffset);
      return newline < 0 ? source.length : newline;
    },

    text(range) {
      const start = assertUtf16Offset(range.start);
      const end = assertUtf16Offset(range.end);
      if (start > end) {
        throw new RangeError(`Range start ${start} is after end ${end}.`);
      }
      return source.slice(start, end);
    },
  };
}

function buildUtf8BoundaryMap(source: string): Map<number, number> {
  const boundaries = new Map<number, number>([[0, 0]]);
  const encoder = new TextEncoder();
  let utf8Offset = 0;
  let utf16Offset = 0;

  for (const character of source) {
    utf8Offset += encoder.encode(character).length;
    utf16Offset += character.length;
    boundaries.set(utf8Offset, utf16Offset);
  }

  return boundaries;
}
