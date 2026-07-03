import { resolve } from "node:path";
import { createOxcParser, runTransform } from "comorph";
import { minimizeRepro, runCodebase, runProject, saveRepro, watchCodebase } from "@comorph/runner";
import type { ReproFailure } from "@comorph/runner";
import configShape from "../codemods/config-shape.js";
import pluginOptions from "../codemods/plugin-options.js";

export const root = resolve(import.meta.dirname, "../legacy-project");

export function inspectConfigSource(source: string) {
  return runTransform({
    transform: configShape,
    parser: createOxcParser(),
    files: [{ path: "src/build.ts", source }],
  });
}

export function dryRunConfig() {
  return runCodebase({
    transform: configShape,
    root,
    files: "src/**/*.{js,ts}",
    assert: { parseOutput: true, idempotent: true, noInternalError: true },
  });
}

export function verifyPluginProject() {
  return runProject({
    transform: pluginOptions,
    root,
    files: "src/**/*.ts",
    commands: [{ name: "syntax check", command: "node --check src/build.ts" }],
  });
}

export function watchConfig() {
  return watchCodebase({
    transform: configShape,
    root,
    files: "src/**/*.ts",
    debounceMs: 20,
  });
}

export async function storeManualRepro(failure: ReproFailure, dir: string) {
  const minimized = await minimizeRepro({
    transform: configShape,
    file: failure.file,
    failure,
  });
  return saveRepro({
    transform: configShape,
    failure: { ...failure, file: minimized.file },
    dir,
    transformImport: "../codemods/config-shape.js",
    minimized: minimized.minimized,
  });
}
