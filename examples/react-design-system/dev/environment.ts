import { resolve } from "node:path";
import { runProject, watchProject } from "@comorph/runner";
import buttonProps from "../codemods/button-props.js";
import stackLayout from "../codemods/stack-layout.js";

export const root = resolve(import.meta.dirname, "../legacy-project");

export function verifyButtons() {
  return runProject({
    transform: buttonProps,
    root,
    files: "src/**/*.tsx",
    commands: ["node --check check-migrated.mjs"],
    assert: { parseOutput: true, idempotent: true, noInternalError: true },
  });
}

export function verifyStackWatch() {
  return watchProject({
    transform: stackLayout,
    root,
    files: "src/**/*.tsx",
    commands: [{ name: "project check", command: "node --check check-migrated.mjs" }],
    debounceMs: 20,
  });
}
