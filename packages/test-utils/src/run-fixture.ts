import type { CodemodModule } from "@comorph/core";
import { runTransform, type RunTransformResult } from "@comorph/engine";
import { createOxcParser } from "@comorph/parser-oxc";
import type { CodemodFixture, TransformFixture } from "./fixture.js";

export async function runFixture(
  transform: CodemodModule,
  fixture: CodemodFixture | TransformFixture,
): Promise<RunTransformResult> {
  return runTransform({
    transform,
    parser:
      "parser" in fixture && fixture.parser !== undefined ? fixture.parser : createOxcParser(),
    files: [
      {
        path:
          ("fileName" in fixture ? fixture.fileName : undefined) ??
          ("path" in fixture ? fixture.path : undefined) ??
          "fixture.ts",
        source: fixture.input,
      },
    ],
  });
}
