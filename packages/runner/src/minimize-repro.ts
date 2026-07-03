import { runTransform } from "@comorph/engine";
import { createOxcParser } from "@comorph/parser-oxc";
import { inferSyntax } from "./assertions.js";
import type { MinimizedRepro, MinimizeReproOptions, ReproReason } from "./types.js";

interface SourceChunk {
  start: number;
  end: number;
  isImport: boolean;
}

export async function minimizeRepro(options: MinimizeReproOptions): Promise<MinimizedRepro> {
  if (
    options.failure.reason === "project-command-failed" &&
    options.preservesFailure === undefined
  ) {
    return unchanged(options);
  }
  const parser = options.parser ?? createOxcParser();
  let parsed;
  try {
    parsed = parser.parse({
      path: options.file.path,
      source: options.file.source,
      syntax: inferSyntax(options.file.path),
    });
  } catch {
    return unchanged(options);
  }
  if (parsed.diagnostics.some((diagnostic) => diagnostic.severity === "failed")) {
    return unchanged(options);
  }

  const chunks = topLevelChunks(parsed.file.ast);
  if (chunks.length < 2) return unchanged(options);
  const initial = await evaluateCandidate(options, options.file.source);
  if (!initial.reproduces) return unchanged(options);

  let selected = chunks.map((_, index) => index);
  const importIndexes = chunks
    .map((chunk, index) => (chunk.isImport ? index : -1))
    .filter((index) => index >= 0);

  for (const [index, chunk] of chunks.entries()) {
    if (chunk.isImport) continue;
    const candidateIndexes = [...new Set([...importIndexes, index])].sort(
      (left, right) => left - right,
    );
    const candidate = renderChunks(options.file.source, chunks, candidateIndexes);
    if ((await evaluateCandidate(options, candidate)).reproduces) {
      selected = candidateIndexes;
      break;
    }
  }

  let changed = true;
  while (changed && selected.length > 1) {
    changed = false;
    for (const index of selected) {
      const candidateIndexes = selected.filter((value) => value !== index);
      if (candidateIndexes.length === 0) continue;
      const candidate = renderChunks(options.file.source, chunks, candidateIndexes);
      if ((await evaluateCandidate(options, candidate)).reproduces) {
        selected = candidateIndexes;
        changed = true;
        break;
      }
    }
  }

  const source = renderChunks(options.file.source, chunks, selected);
  const final = await evaluateCandidate(options, source);
  if (!final.reproduces || source.length >= options.file.source.length) {
    return unchanged(options);
  }
  return {
    reason: options.failure.reason,
    minimized: true,
    file: {
      path: options.file.path,
      source,
      output: final.output,
    },
  };
}

async function evaluateCandidate(
  options: MinimizeReproOptions,
  source: string,
): Promise<{ reproduces: boolean; output: string }> {
  const parser = options.parser ?? createOxcParser();
  const first = await runTransform({
    transform: options.transform,
    parser,
    files: [{ path: options.file.path, source }],
  });
  const output = first.files[0]?.output ?? source;
  const reason = options.failure.reason;
  if (options.preservesFailure !== undefined) {
    return {
      reproduces: await options.preservesFailure({
        path: options.file.path,
        source,
        output,
      }),
      output,
    };
  }

  if (reason === "internal-error") {
    const reproduces = first.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "engine.internal-error" ||
        diagnostic.code === "patch.overlap" ||
        diagnostic.code === "patch.missing-span",
    );
    return { reproduces, output };
  }
  if (reason === "parse-output-failed") {
    const parsed = parser.parse({
      path: options.file.path,
      source: output,
      syntax: inferSyntax(options.file.path),
    });
    return {
      reproduces: parsed.diagnostics.some((diagnostic) => diagnostic.severity === "failed"),
      output,
    };
  }
  if (reason === "idempotent-failed") {
    const second = await runTransform({
      transform: options.transform,
      parser,
      files: [{ path: options.file.path, source: output }],
    });
    return {
      reproduces: second.files[0]?.output !== output,
      output,
    };
  }
  return { reproduces: false, output };
}

function topLevelChunks(ast: unknown): SourceChunk[] {
  const program = ast as {
    body?: readonly { start?: unknown; end?: unknown; type?: unknown }[];
  };
  return (program.body ?? [])
    .filter(
      (node): node is { start: number; end: number; type?: unknown } =>
        typeof node.start === "number" && typeof node.end === "number",
    )
    .map((node) => ({
      start: node.start,
      end: node.end,
      isImport: node.type === "ImportDeclaration",
    }))
    .sort((left, right) => left.start - right.start);
}

function renderChunks(
  source: string,
  chunks: readonly SourceChunk[],
  selected: readonly number[],
): string {
  return selected
    .map((index) => {
      const chunk = chunks[index];
      return chunk === undefined ? "" : source.slice(chunk.start, chunk.end).trim();
    })
    .filter((chunk) => chunk.length > 0)
    .join("\n");
}

function unchanged(options: MinimizeReproOptions): MinimizedRepro {
  return {
    reason: options.failure.reason,
    minimized: false,
    file: options.file,
  };
}

export function assertionForReason(reason: ReproReason) {
  return {
    parseOutput: reason === "parse-output-failed",
    idempotent: reason === "idempotent-failed",
    noInternalError: reason === "internal-error",
  };
}
