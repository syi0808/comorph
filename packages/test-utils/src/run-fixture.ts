import type { CodemodModule } from "@comorph/core";
import { runTransform, type RunTransformResult } from "@comorph/engine";
import { createOxcParser } from "@comorph/parser-oxc";
import type { TransformFixture } from "./fixture.js";

export async function runFixture(
  transform: CodemodModule,
  fixture: TransformFixture,
): Promise<RunTransformResult> {
  return runTransform({
    transform,
    parser: createOxcParser(),
    files: [
      {
        path: fixture.path ?? "fixture.ts",
        source: fixture.input
      }
    ]
  });
}
