import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { codemod } from "@comorph/core";
import { call, capture } from "@comorph/pattern";
import { createOxcParser } from "@comorph/parser-oxc";
import type { TemplateNode } from "@comorph/types";
import { afterEach, describe, expect, it } from "vitest";
import {
  minimizeRepro,
  runCodebase,
  runProject,
  saveRepro,
  watchCodebase,
  watchProject,
} from "../src/index.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const replaceOne = codemod("replace-one", ({ files }) => {
  files
    .ts()
    .find(call`target(${capture("value")})`)
    .edit(({ value }) => {
      if (value.text() === "1") value.replaceWith(2);
    });
});

describe("runCodebase", () => {
  it("discovers files, dry-runs transforms, and returns the specified summary shape", async () => {
    const root = await project({
      "src/a.ts": "target(1);\n",
      "src/b.ts": "other();\n",
      "ignored/c.ts": "target(1);\n",
      "node_modules/pkg/index.ts": "target(1);\n",
    });

    const result = await runCodebase({
      transform: replaceOne,
      root,
      files: "**/*.ts",
      ignore: "ignored/**",
      assert: {
        parseOutput: true,
        idempotent: true,
        noInternalError: true,
      },
    });

    expect(result.summary).toEqual({
      scanned: 2,
      matched: 1,
      changed: 1,
      unchanged: 1,
      skipped: 0,
      review: 0,
      failed: 0,
      repros: 0,
    });
    expect(result.files[0]).toMatchObject({
      path: "src/a.ts",
      output: "target(2);\n",
      changed: true,
      matches: 1,
      diagnostics: [],
    });
    expect(await readFile(join(root, "src/a.ts"), "utf8")).toBe("target(1);\n");
  });

  it("writes successful outputs only when write is enabled", async () => {
    const root = await project({ "input.ts": "target(1);\n" });
    await runCodebase({ transform: replaceOne, root, write: true });
    expect(await readFile(join(root, "input.ts"), "utf8")).toBe("target(2);\n");
  });

  it("reports parse-output, idempotency, and internal-error assertion failures", async () => {
    const root = await project({ "input.ts": "target(1);\n" });
    const invalidNode: TemplateNode = { nodeInputBrand: "template", source: "(" };
    const invalid = codemod("invalid-output", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(({ value }) => value.replaceWith(invalidNode));
    });
    const changing = codemod("non-idempotent", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(({ value }) => value.replaceWith(Number(value.text()) + 1));
    });
    const crashing = codemod("internal-error", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(() => {
          throw new Error("boom");
        });
    });

    const parse = await runCodebase({
      transform: invalid,
      root,
      assert: { parseOutput: true },
    });
    const idempotent = await runCodebase({
      transform: changing,
      root,
      assert: { idempotent: true },
    });
    const internal = await runCodebase({
      transform: crashing,
      root,
      assert: { noInternalError: true },
    });

    expect(parse.diagnostics.map((diagnostic) => diagnostic.code)).toContain("assert.parse-output");
    expect(idempotent.diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      "assert.idempotent",
    );
    expect(internal.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "engine.internal-error",
      "assert.internal-error",
    ]);
    expect(parse.summary.failed).toBe(1);
  });

  it("detects an internal error that occurs only on the idempotency pass", async () => {
    const root = await project({ "input.ts": "target(1);\n" });
    const secondPassCrash = codemod("second-pass-crash", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(({ value }) => {
          if (value.text() === "1") value.replaceWith(2);
          else throw new Error("second pass");
        });
    });
    const result = await runCodebase({
      transform: secondPassCrash,
      root,
      assert: { idempotent: true, noInternalError: true },
    });
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "assert.internal-error",
        message: "The idempotency pass reported engine.internal-error.",
      }),
    );
  });

  it("converts parser exceptions into runner assertion diagnostics", async () => {
    const root = await project({ "input.ts": "target(1);\n" });
    const parser = {
      ...createOxcParser(),
      parse() {
        throw new Error("custom parser failed");
      },
    };
    const result = await runCodebase({
      transform: replaceOne,
      root,
      parser,
      assert: { parseOutput: true, noInternalError: true },
    });
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "engine.internal-error",
      "assert.internal-error",
      "assert.parse-output",
    ]);
  });

  it("saves and minimizes automatically captured failures", async () => {
    const root = await project({
      "input.ts": "unrelated();\ntarget(1);\nanother();\n",
    });
    const crashing = codemod("crashing-transform", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(() => {
          throw new Error("boom");
        });
    });
    const result = await runCodebase({
      transform: crashing,
      root,
      assert: { noInternalError: true },
      repro: {
        save: true,
        minimize: true,
        dir: "repros",
        transformImport: "../transform.js",
      },
    });

    expect(result.repros).toHaveLength(1);
    expect(result.repros[0]).toMatchObject({
      reason: "internal-error",
      minimized: true,
    });
    const content = await readFile(result.repros[0]!.path, "utf8");
    expect(content).toContain('import transform from "../transform.js"');
    expect(content).toContain('input: "target(1);"');
    expect(content).toContain('"noInternalError": true');
  });

  it("captures a transform setup failure as a global framework repro", async () => {
    const root = await project({ "input.ts": "before();\nafter();\n" });
    const setupCrash = codemod("setup-crash", () => {
      throw new Error("setup failed");
    });
    const result = await runCodebase({
      transform: setupCrash,
      root,
      repro: { save: true, dir: "repros" },
    });
    expect(result.summary.failed).toBe(1);
    expect(result.diagnostics[0]).toMatchObject({
      code: "engine.internal-error",
      message: "setup failed",
    });
    expect(result.repros).toHaveLength(1);
    expect(result.repros[0]?.reason).toBe("internal-error");
  });
});

describe("project commands", () => {
  it("returns immediately when no project commands are configured", async () => {
    const root = await project({ "input.ts": "target(1);\n" });
    const result = await runProject({ transform: replaceOne, root });
    expect(result.commands).toEqual([]);
    expect(result.summary.changed).toBe(1);
  });

  it("runs commands against transformed files without mutating a dry-run project", async () => {
    const root = await project({ "src/input.ts": "target(1);\n" });
    const command =
      "node -e \"const fs=require('node:fs');process.exit(fs.readFileSync('src/input.ts','utf8').includes('target(2)')?0:1)\"";
    const result = await runProject({
      transform: replaceOne,
      root,
      commands: [{ name: "check transformed file", command }],
    });

    expect(result.commands[0]).toMatchObject({
      name: "check transformed file",
      passed: true,
      exitCode: 0,
    });
    expect(await readFile(join(root, "src/input.ts"), "utf8")).toBe("target(1);\n");
  });

  it("captures failed command output as a project diagnostic and repro", async () => {
    const root = await project({ "input.ts": "target(1);\n" });
    const result = await runProject({
      transform: replaceOne,
      root,
      commands: ["node -e \"console.error('semantic failure');process.exit(3)\""],
      repro: { save: true, dir: "repros" },
    });

    expect(result.commands[0]).toMatchObject({
      passed: false,
      exitCode: 3,
      stderr: "semantic failure\n",
    });
    expect(result.diagnostics.at(-1)).toMatchObject({
      code: "project.command-failed",
      severity: "failed",
      file: "input.ts",
    });
    expect(result.repros.at(-1)?.reason).toBe("project-command-failed");
    expect(await readFile(result.repros.at(-1)!.path, "utf8")).toContain(
      '"command": "node -e \\"console.error(\'semantic failure\');process.exit(3)\\""',
    );
  });

  it("minimizes a project repro by rerunning the failed command", async () => {
    const root = await project({
      "input.ts": "before();\ntarget(1);\nafter();\n",
    });
    const command =
      "node -e \"const fs=require('node:fs');process.exit(fs.readFileSync('input.ts','utf8').includes('target(2)')?1:0)\"";
    const result = await runProject({
      transform: replaceOne,
      root,
      commands: [{ name: "semantic check", command }],
      repro: { save: true, minimize: true, dir: "repros" },
    });
    expect(result.repros).toHaveLength(1);
    expect(result.repros[0]?.minimized).toBe(true);
    expect(await readFile(result.repros[0]!.path, "utf8")).toContain('input: "target(1);"');
  });

  it("rejects command working directories outside the staged project", async () => {
    const root = await project({ "input.ts": "target(1);\n" });
    const result = await runProject({
      transform: replaceOne,
      root,
      commands: [{ command: 'node -e "process.exit(0)"', cwd: ".." }],
    });
    expect(result.commands[0]).toMatchObject({
      passed: false,
      exitCode: null,
      stderr: "Project command cwd must stay inside the project root.",
    });
  });

  it("runs commands in-place after an explicitly requested write", async () => {
    const root = await project({ "input.ts": "target(1);\n" });
    const result = await runProject({
      transform: replaceOne,
      root,
      write: true,
      env: { EXPECTED_VALUE: "target(2)" },
      commands: [
        "node -e \"const fs=require('node:fs');process.exit(fs.readFileSync('input.ts','utf8').includes(process.env.EXPECTED_VALUE)?0:1)\"",
      ],
    });
    expect(result.commands[0]?.passed).toBe(true);
    expect(await readFile(join(root, "input.ts"), "utf8")).toBe("target(2);\n");
  });

  it("terminates commands after their configured timeout", async () => {
    const root = await project({ "input.ts": "target(1);\n" });
    const result = await runProject({
      transform: replaceOne,
      root,
      commands: [
        {
          name: "slow command",
          command: 'node -e "setInterval(()=>{},1000)"',
          timeoutMs: 30,
        },
      ],
    });
    expect(result.commands[0]).toMatchObject({
      name: "slow command",
      passed: false,
      timedOut: true,
    });
    expect(result.diagnostics.at(-1)?.message).toContain("after timing out");
  });
});

describe("repro APIs", () => {
  it("minimizes a file while preserving the selected failure", async () => {
    const crashing = codemod("crash", ({ files }) => {
      files
        .ts()
        .find(call`target(${capture("value")})`)
        .edit(() => {
          throw new Error("boom");
        });
    });
    const file = {
      path: "input.ts",
      source: "before();\ntarget(1);\nafter();",
    };
    const result = await minimizeRepro({
      transform: crashing,
      file,
      failure: { reason: "internal-error", file },
    });
    expect(result).toMatchObject({
      minimized: true,
      file: { source: "target(1);" },
    });
  });

  it.each([
    [
      "parse-output-failed" as const,
      codemod("invalid", ({ files }) => {
        const invalidNode: TemplateNode = { nodeInputBrand: "template", source: "(" };
        files
          .ts()
          .find(call`target(${capture("value")})`)
          .edit(({ value }) => value.replaceWith(invalidNode));
      }),
    ],
    [
      "idempotent-failed" as const,
      codemod("changing", ({ files }) => {
        files
          .ts()
          .find(call`target(${capture("value")})`)
          .edit(({ value }) => value.replaceWith(Number(value.text()) + 1));
      }),
    ],
  ])("minimizes a %s invariant failure", async (reason, transform) => {
    const file = {
      path: "input.ts",
      source: "unrelated();\ntarget(1);",
    };
    const result = await minimizeRepro({
      transform,
      file,
      failure: { reason, file },
    });
    expect(result).toMatchObject({
      reason,
      minimized: true,
      file: { source: "target(1);" },
    });
  });

  it("leaves non-reproducible and project-command failures unchanged", async () => {
    const file = { path: "input.ts", source: "before();\nafter();" };
    const manual = await minimizeRepro({
      transform: replaceOne,
      file,
      failure: { reason: "manual", file },
    });
    const projectFailure = await minimizeRepro({
      transform: replaceOne,
      file,
      failure: { reason: "project-command-failed", file },
    });
    expect(manual.minimized).toBe(false);
    expect(projectFailure.minimized).toBe(false);
  });

  it("writes a stable standalone testCodemod fixture", async () => {
    const root = await project({});
    const saved = await saveRepro({
      transform: replaceOne,
      dir: root,
      failure: {
        reason: "manual",
        file: {
          path: "input.ts",
          source: "target(1);",
          output: "target(2);",
        },
      },
    });
    const content = await readFile(saved.path, "utf8");
    expect(content).toContain('name: "repro: manual in input.ts"');
    expect(content).toContain('output: "target(2);"');

    await writeFile(saved.path, "// user-owned repro\n", "utf8");
    const same = await saveRepro({
      transform: replaceOne,
      dir: root,
      failure: {
        reason: "manual",
        file: {
          path: "input.ts",
          source: "target(1);",
          output: "target(2);",
        },
      },
    });
    expect(same.path).toBe(saved.path);
    expect(await readFile(saved.path, "utf8")).toBe("// user-owned repro\n");
  });
});

describe("watchCodebase", () => {
  it("reruns after a source file changes and can be closed", async () => {
    const root = await project({ "input.ts": "target(1);\n" });
    let resolveSecond: ((value: number) => void) | undefined;
    const secondRun = new Promise<number>((resolve) => {
      resolveSecond = resolve;
    });
    let runs = 0;
    const handle = await watchCodebase({
      transform: replaceOne,
      root,
      debounceMs: 10,
      onResult(result) {
        runs += 1;
        if (runs === 2) resolveSecond?.(result.summary.changed);
      },
    });
    await writeFile(join(root, "input.ts"), "other();\n", "utf8");
    const timeout = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error("watch did not rerun")), 2_000);
    });

    expect(await Promise.race([secondRun, timeout])).toBe(0);
    expect(handle.initial.summary.changed).toBe(1);
    expect(handle.latest.summary.changed).toBe(0);
    await handle.close();
  });

  it("watches project runs and accepts additional transform paths", async () => {
    const root = await project({ "input.ts": "target(1);\n" });
    const transformPath = join(root, "..", `transform-${Date.now()}.ts`);
    await writeFile(transformPath, "// transform\n", "utf8");
    roots.push(transformPath);
    let resolveSecond: (() => void) | undefined;
    const secondRun = new Promise<void>((resolve) => {
      resolveSecond = resolve;
    });
    let runs = 0;
    const handle = await watchProject({
      transform: replaceOne,
      root,
      commands: [],
      watch: transformPath,
      debounceMs: 10,
      onResult() {
        runs += 1;
        if (runs === 2) resolveSecond?.();
      },
    });
    await writeFile(transformPath, "// changed transform\n", "utf8");
    await Promise.race([
      secondRun,
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error("transform watch did not rerun")), 2_000);
      }),
    ]);
    expect(handle.latest.commands).toEqual([]);
    await handle.close();
  });
});

async function project(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "comorph-runner-test-"));
  roots.push(root);
  for (const [path, source] of Object.entries(files)) {
    const absolute = join(root, path);
    await mkdir(join(absolute, ".."), { recursive: true });
    await writeFile(absolute, source, "utf8");
  }
  return root;
}
