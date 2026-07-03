import { resolve } from "node:path";
import { runCodebase, runProject, watchCodebase } from "@comorph/runner";
import loggerApi from "../codemods/logger-api.js";
import middlewareSignature from "../codemods/middleware-signature.js";

export const root = resolve(import.meta.dirname, "../legacy-project");

export function dryRunMiddleware() {
  return runCodebase({
    transform: middlewareSignature,
    root,
    files: "src/**/*.ts",
    assert: { parseOutput: true, idempotent: true, noInternalError: true },
  });
}

export function verifyLogger() {
  return runProject({
    transform: loggerApi,
    root,
    files: "src/**/*.ts",
    commands: [{ name: "project syntax", command: "node --check check-migrated.mjs" }],
  });
}

export function watchLogger() {
  return watchCodebase({
    transform: loggerApi,
    root,
    files: "src/**/*.ts",
    watch: "../codemods/logger-api.ts",
    debounceMs: 20,
  });
}
