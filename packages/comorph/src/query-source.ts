import { findMatches, type ParserAdapter } from "@comorph/engine";
import { createOxcParser } from "@comorph/parser-oxc";
import type { CaptureMap, Pattern, PatternCaptures } from "@comorph/types";

export interface QuerySourceOptions {
  filePath: string;
  language?: "jsLike" | "js" | "jsx" | "ts" | "tsx" | "javascript" | "typescript";
}

export interface ReadonlyQueryRoot {
  find<P extends Pattern>(pattern: P): ReadonlyMatchedQuery<PatternCaptures<P>>;
}

export interface ReadonlyMatchedQuery<Captures extends CaptureMap> {
  where(predicate: (context: Captures) => boolean): ReadonlyMatchedQuery<Captures>;
  some(): boolean;
  count(): number;
  forEach(callback: (context: Captures) => void): void;
}

export function querySource(source: string, options: QuerySourceOptions): ReadonlyQueryRoot {
  const parser = createOxcParser();
  const filePath = options.filePath;
  const parsed = parser.parse({
    path: filePath,
    source,
    syntax: syntaxFor(options.language, filePath),
  });
  if (parsed.diagnostics.some((diagnostic) => diagnostic.severity === "failed")) {
    throw new SyntaxError(parsed.diagnostics.map((diagnostic) => diagnostic.message).join("\n"));
  }

  return {
    find(pattern) {
      return createReadonlyMatchedQuery(
        () => findMatches(parsed.file, parser as ParserAdapter, pattern),
        [],
      );
    },
  };
}

function createReadonlyMatchedQuery<Captures extends CaptureMap>(
  read: () => readonly { captures: CaptureMap }[],
  predicates: readonly ((context: Captures) => boolean)[],
): ReadonlyMatchedQuery<Captures> {
  const matches = (): Captures[] =>
    read()
      .map((match) => match.captures as Captures)
      .filter((context) => predicates.every((predicate) => predicate(context)));

  return {
    where(predicate) {
      return createReadonlyMatchedQuery(read, [...predicates, predicate]);
    },
    some() {
      return matches().length > 0;
    },
    count() {
      return matches().length;
    },
    forEach(callback) {
      for (const match of matches()) callback(match);
    },
  };
}

function syntaxFor(
  language: QuerySourceOptions["language"],
  filePath: string,
): "js" | "jsx" | "ts" | "tsx" {
  if (language === "jsx") return "jsx";
  if (language === "tsx") return "tsx";
  if (language === "js" || language === "javascript") return "js";
  if (language === "ts" || language === "typescript") return "ts";
  if (filePath.endsWith(".tsx")) return "tsx";
  if (filePath.endsWith(".jsx")) return "jsx";
  if (/\.(?:ts|mts|cts)$/.test(filePath)) return "ts";
  return "js";
}
