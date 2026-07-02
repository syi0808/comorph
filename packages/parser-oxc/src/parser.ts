import type {
  ParseInput,
  ParserAdapter,
  ParseResult
} from "@comorph/engine";
import type { Diagnostic } from "@comorph/types";
import { parseSync } from "oxc-parser";
import { oxcAstAdapter, type OxcNode } from "./adapter.js";

export function createOxcParser(): ParserAdapter<OxcNode> {
  return {
    name: "oxc",
    ast: oxcAstAdapter,

    parse(input: ParseInput): ParseResult<OxcNode> {
      const result = parseSync(input.path, input.source, {
        lang: input.syntax,
        range: true,
        preserveParens: false
      });
      return {
        file: {
          path: input.path,
          source: input.source,
          ast: result.program as unknown as OxcNode
        },
        diagnostics: result.errors.map((error) =>
          parserDiagnostic(input.path, error),
        )
      };
    }
  };
}

function parserDiagnostic(file: string, error: unknown): Diagnostic {
  const value = error as {
    message?: unknown;
    start?: unknown;
    end?: unknown;
  };
  const hasRange =
    typeof value.start === "number" && typeof value.end === "number";

  return {
    code: "engine.parse-error",
    severity: "failed",
    file,
    ...(hasRange
      ? { range: { start: value.start as number, end: value.end as number } }
      : {}),
    message:
      typeof value.message === "string"
        ? value.message
        : "OXC could not parse the source file.",
    confidence: "unsafe"
  };
}
