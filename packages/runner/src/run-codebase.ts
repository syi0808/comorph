import { glob, readFile, stat, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { runTransform } from "@comorph/engine";
import { createOxcParser } from "@comorph/parser-oxc";
import type { Diagnostic } from "@comorph/types";
import { reasonForDiagnostic, verifyOutput } from "./assertions.js";
import { minimizeRepro } from "./minimize-repro.js";
import { saveRepro } from "./save-repro.js";
import type {
  ReproFailure,
  RunCodebaseOptions,
  RunCodebaseResult,
  RunFileResult,
  RunSummary,
} from "./types.js";

const DEFAULT_FILES = "**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}";
const DEFAULT_IGNORES = ["**/node_modules/**", "**/.git/**"];

export async function runCodebase(options: RunCodebaseOptions): Promise<RunCodebaseResult> {
  const root = resolve(options.root);
  const parser = options.parser ?? createOxcParser();
  const paths = await discoverFiles(root, options.files, options.ignore);
  const inputs = await Promise.all(
    paths.map(async (path) => ({
      path,
      source: await readFile(resolve(root, path), "utf8"),
    })),
  );
  const transformed = await runTransform({
    transform: options.transform,
    parser,
    files: inputs,
  });
  const diagnostics: Diagnostic[] = [...transformed.diagnostics];
  const files: RunFileResult[] = [];

  for (const transformedFile of transformed.files) {
    const ownDiagnostics = diagnostics.filter(
      (diagnostic) => diagnostic.file === transformedFile.path,
    );
    const assertionDiagnostics = await verifyOutput(
      options.transform,
      parser,
      transformedFile,
      ownDiagnostics,
      options.assert,
    );
    diagnostics.push(...assertionDiagnostics);
    const fileDiagnostics = [...ownDiagnostics, ...assertionDiagnostics];
    files.push({
      ...transformedFile,
      diagnostics: fileDiagnostics,
    });
  }

  if (options.write === true) {
    await Promise.all(
      files
        .filter(
          (file) =>
            file.changed &&
            !file.diagnostics.some((diagnostic) => diagnostic.severity === "failed"),
        )
        .map((file) => writeFile(resolve(root, file.path), file.output, "utf8")),
    );
  }

  const repros = await saveAutomaticRepros(options, root, files, diagnostics);
  return {
    summary: summarize(files, diagnostics, repros.length),
    files,
    diagnostics,
    repros,
  };
}

async function discoverFiles(
  root: string,
  files: string | readonly string[] | undefined,
  ignore: string | readonly string[] | undefined,
): Promise<string[]> {
  const patterns = toArray(files ?? DEFAULT_FILES);
  const ignores = [...DEFAULT_IGNORES, ...toArray(ignore)];
  const discovered = new Set<string>();

  for await (const entry of glob(patterns, {
    cwd: root,
    exclude: ignores,
  })) {
    const relativePath = normalizePath(entry);
    const absolutePath = resolve(root, relativePath);
    if (!isInside(root, absolutePath)) continue;
    if ((await stat(absolutePath)).isFile()) discovered.add(relativePath);
  }

  return [...discovered].sort();
}

async function saveAutomaticRepros(
  options: RunCodebaseOptions,
  root: string,
  files: readonly RunFileResult[],
  diagnostics: readonly Diagnostic[],
) {
  if (options.repro?.save !== true) return [];
  const dir = resolve(root, options.repro.dir ?? "comorph-repros");
  const saved = [];
  const savedKeys = new Set<string>();

  const representative = files[0];
  const candidates = [
    ...files.map((file) => ({ file, diagnostics: file.diagnostics })),
    ...(representative === undefined
      ? []
      : [
          {
            file: representative,
            diagnostics: diagnostics.filter((diagnostic) => diagnostic.file === undefined),
          },
        ]),
  ];
  for (const { file, diagnostics: candidateDiagnostics } of candidates) {
    for (const diagnostic of candidateDiagnostics) {
      const reason = reasonForDiagnostic(diagnostic);
      const key = `${file.path}\0${reason ?? ""}`;
      if (reason === undefined || savedKeys.has(key)) continue;
      savedKeys.add(key);
      let failure: ReproFailure = {
        reason,
        file: {
          path: file.path,
          source: file.source,
          output: file.output,
        },
        diagnostic,
      };
      let minimized = false;
      if (options.repro.minimize === true) {
        const result = await minimizeRepro({
          transform: options.transform,
          ...(options.parser === undefined ? {} : { parser: options.parser }),
          file: failure.file,
          failure,
        });
        failure = { ...failure, file: result.file };
        minimized = result.minimized;
      }
      saved.push(
        await saveRepro({
          transform: options.transform,
          failure,
          dir,
          ...(options.repro.transformImport === undefined
            ? {}
            : { transformImport: options.repro.transformImport }),
          minimized,
        }),
      );
    }
  }

  return saved;
}

function summarize(
  files: readonly RunFileResult[],
  diagnostics: readonly Diagnostic[],
  repros: number,
): RunSummary {
  const failedFiles = new Set(
    diagnostics
      .filter((diagnostic) => diagnostic.severity === "failed")
      .map((diagnostic) => diagnostic.file)
      .filter((path): path is string => path !== undefined),
  );
  const globalFailures = diagnostics.filter(
    (diagnostic) => diagnostic.severity === "failed" && diagnostic.file === undefined,
  ).length;
  return {
    scanned: files.length,
    matched: files.reduce((total, file) => total + file.matches, 0),
    changed: files.filter((file) => file.changed).length,
    unchanged: files.filter((file) => !file.changed).length,
    skipped: diagnostics.filter((diagnostic) => diagnostic.severity === "skipped").length,
    review: diagnostics.filter((diagnostic) => diagnostic.severity === "review").length,
    failed: failedFiles.size + globalFailures,
    repros,
  };
}

function toArray(value: string | readonly string[] | undefined): string[] {
  if (value === undefined) return [];
  return typeof value === "string" ? [value] : [...value];
}

function normalizePath(path: string): string {
  return path.split(sep).join("/");
}

function isInside(root: string, path: string): boolean {
  if (isAbsolute(relative(root, path)) || relative(root, path).startsWith("..")) return false;
  return true;
}
