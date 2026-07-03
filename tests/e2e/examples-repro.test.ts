import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { promisify } from "node:util";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runProject } from "@comorph/runner";
import { afterEach, describe, expect, it } from "vitest";
import configReproTransform from "../../examples/config-modernization/codemods/plugin-options.js";
import buttonProps from "../../examples/react-design-system/codemods/button-props.js";
import loggerApi from "../../examples/node-service/codemods/logger-api.js";

const execFileAsync = promisify(execFile);
const repositoryRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

const examples = [
  {
    directory: "config-modernization",
    file: "repro-cases/dynamic-config.ts",
    transform: configReproTransform,
    transformImport: "../codemods/plugin-options.js",
  },
  {
    directory: "react-design-system",
    file: "repro-cases/DynamicButton.tsx",
    transform: buttonProps,
    transformImport: "../codemods/button-props.js",
  },
  {
    directory: "node-service",
    file: "repro-cases/dynamic-logger.ts",
    transform: loggerApi,
    transformImport: "../codemods/logger-api.js",
  },
] as const;

describe("example repro development environments", () => {
  it.each(examples)(
    "automatically adds and executes a repro test for $directory",
    async ({ directory, file, transform, transformImport }) => {
      const temporaryRoot = await mkdtemp(join(repositoryRoot, ".tmp-comorph-example-"));
      temporaryRoots.push(temporaryRoot);
      const exampleRoot = join(temporaryRoot, directory);
      await cp(join(repositoryRoot, "examples", directory), exampleRoot, { recursive: true });

      const projectRoot = join(exampleRoot, "legacy-project");
      const result = await runProject({
        transform,
        root: projectRoot,
        files: file,
        commands: [{ name: "no legacy APIs", command: "node check-migrated.mjs" }],
        assert: { parseOutput: true, idempotent: true, noInternalError: true },
        repro: {
          save: true,
          minimize: true,
          dir: "../comorph-repros",
          transformImport,
        },
      });

      expect(result.commands).toHaveLength(1);
      expect(result.commands[0]?.passed).toBe(false);
      expect(result.repros).toHaveLength(1);
      expect(result.repros[0]?.reason).toBe("project-command-failed");
      const reproPath = result.repros[0]!.path;
      const repro = await readFile(reproPath, "utf8");
      expect(repro).toContain('"reason": "project-command-failed"');
      expect(repro).toContain('import { testCodemod } from "@comorph/test-utils"');
      expect(repro).toContain(`from "${transformImport}"`);

      const vitest = join(repositoryRoot, "node_modules", ".bin", "vitest");
      const executed = await execFileAsync(
        vitest,
        ["run", "--config", join(exampleRoot, "vitest.config.ts"), reproPath],
        { cwd: exampleRoot, timeout: 10_000 },
      );
      expect(executed.stderr).not.toContain("FAIL");
    },
    20_000,
  );
});
