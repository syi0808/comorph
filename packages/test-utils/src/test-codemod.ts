import type { CodemodModule } from "@comorph/core";
import { runTransform } from "@comorph/engine";
import { createOxcParser } from "@comorph/parser-oxc";
import type { Diagnostic } from "@comorph/types";
import { expect, test } from "vitest";
import type { CodemodFixture, ExpectedDiagnostic } from "./fixture.js";

export function testCodemod(transform: CodemodModule, fixture: CodemodFixture): void {
  test(fixture.name, async () => {
    validateFixture(fixture);
    const parser = fixture.parser ?? createOxcParser();
    const path = fixture.fileName ?? "fixture.ts";
    const input = normalizeBlock(fixture.input);
    const expectedOutput =
      fixture.output === undefined ? undefined : normalizeBlock(fixture.output);
    const result = await runTransform({
      transform,
      parser,
      files: [{ path, source: input }],
    });
    const file = result.files[0];
    expect(file, "The fixture did not produce a file result.").toBeDefined();
    if (file === undefined) return;

    if (fixture.unchanged === true) {
      expect(file.output).toBe(input);
    } else {
      expect(file.output).toBe(expectedOutput);
    }

    assertDiagnostics(result.diagnostics, fixture.diagnostics ?? []);

    if (fixture.assert?.noInternalError === true) {
      const internalErrors = result.diagnostics.filter(
        (diagnostic) => diagnostic.code === "engine.internal-error",
      );
      expect(internalErrors, formatDiagnostics(internalErrors)).toEqual([]);
    }

    if (fixture.assert?.parseOutput === true) {
      const parsed = parser.parse({
        path,
        source: file.output,
        syntax: inferSyntax(path),
      });
      const parseErrors = parsed.diagnostics.filter(
        (diagnostic) => diagnostic.severity === "failed",
      );
      expect(parseErrors, formatDiagnostics(parseErrors)).toEqual([]);
    }

    if (fixture.assert?.idempotent === true) {
      const second = await runTransform({
        transform,
        parser,
        files: [{ path, source: file.output }],
      });
      expect(second.files[0]?.output).toBe(file.output);
      if (fixture.assert.noInternalError === true) {
        const internalErrors = second.diagnostics.filter(
          (diagnostic) => diagnostic.code === "engine.internal-error",
        );
        expect(internalErrors, formatDiagnostics(internalErrors)).toEqual([]);
      }
    }
  });
}

function validateFixture(fixture: CodemodFixture): void {
  const hasOutput = fixture.output !== undefined;
  const isUnchanged = fixture.unchanged === true;
  if (hasOutput === isUnchanged) {
    throw new TypeError(
      `Fixture "${fixture.name}" must specify exactly one of output or unchanged: true.`,
    );
  }
}

function assertDiagnostics(
  actual: readonly Diagnostic[],
  expected: readonly ExpectedDiagnostic[],
): void {
  expect(actual).toHaveLength(expected.length);
  for (const [index, diagnostic] of expected.entries()) {
    expect(actual[index]).toEqual(expect.objectContaining(diagnostic));
  }
}

function normalizeBlock(source: string): string {
  const normalized = source.replaceAll("\r\n", "\n");
  const lines = normalized.split("\n");
  while (lines[0]?.trim() === "") lines.shift();
  while (lines.at(-1)?.trim() === "") lines.pop();
  const indents = lines
    .filter((line) => line.trim().length > 0)
    .map((line) => line.match(/^[\t ]*/u)?.[0].length ?? 0);
  const commonIndent = indents.length === 0 ? 0 : Math.min(...indents);
  return lines.map((line) => line.slice(commonIndent)).join("\n");
}

function formatDiagnostics(diagnostics: readonly Diagnostic[]): string {
  return diagnostics
    .map((diagnostic) => `${diagnostic.code} (${diagnostic.severity}): ${diagnostic.message}`)
    .join("\n");
}

function inferSyntax(path: string): "js" | "jsx" | "ts" | "tsx" {
  if (path.endsWith(".tsx")) return "tsx";
  if (path.endsWith(".ts") || path.endsWith(".mts") || path.endsWith(".cts")) return "ts";
  if (path.endsWith(".jsx")) return "jsx";
  return "js";
}
