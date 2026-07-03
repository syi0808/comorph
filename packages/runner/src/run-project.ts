import { spawn } from "node:child_process";
import { cp, lstat, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Diagnostic } from "@comorph/types";
import { minimizeRepro } from "./minimize-repro.js";
import { runCodebase } from "./run-codebase.js";
import { saveRepro } from "./save-repro.js";
import type {
  ProjectCommand,
  ProjectCommandResult,
  ReproFailure,
  RunProjectOptions,
  RunProjectResult,
} from "./types.js";

export async function runProject(options: RunProjectOptions): Promise<RunProjectResult> {
  const codebase = await runCodebase(options);
  if (options.commands === undefined || options.commands.length === 0) {
    return { ...codebase, commands: [] };
  }

  const root = resolve(options.root);
  let executionRoot = root;
  let temporaryRoot: string | undefined;
  if (options.write !== true) {
    temporaryRoot = await stageProject(root);
    executionRoot = temporaryRoot;
    await Promise.all(
      codebase.files
        .filter((file) => file.changed)
        .map((file) => writeFile(resolve(executionRoot, file.path), file.output, "utf8")),
    );
  }

  const commands: ProjectCommandResult[] = [];
  try {
    for (const command of options.commands) {
      commands.push(await runCommand(command, executionRoot, options));
    }
  } finally {
    if (temporaryRoot !== undefined) {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  }

  const failedEntries = commands
    .map((command, index) => ({ command, index }))
    .filter(({ command }) => !command.passed);
  const failedCommands = failedEntries.map(({ command }) => command);
  const commandDiagnostics = failedCommands.map(commandDiagnostic);
  const files = codebase.files.map((file) => ({
    ...file,
    diagnostics: [...file.diagnostics],
  }));
  const representative = files.find((file) => file.changed) ?? files[0];
  if (representative !== undefined) {
    for (const diagnostic of commandDiagnostics) {
      diagnostic.file = representative.path;
      representative.diagnostics.push(diagnostic);
    }
  }

  const repros = [...codebase.repros];
  if (options.repro?.save === true && representative !== undefined) {
    for (const { command, index } of failedEntries) {
      let failure: ReproFailure = {
        reason: "project-command-failed",
        name: `repro: project command "${command.name}" failed`,
        file: {
          path: representative.path,
          source: representative.source,
          output: representative.output,
        },
        diagnostic: commandDiagnostic(command),
        command,
      };
      let minimized = false;
      const commandInput = options.commands[index];
      if (options.repro.minimize === true && commandInput !== undefined) {
        const result = await minimizeRepro({
          transform: options.transform,
          ...(options.parser === undefined ? {} : { parser: options.parser }),
          file: failure.file,
          failure,
          preservesFailure: (candidate) =>
            projectCommandStillFails(root, files, candidate, commandInput, options),
        });
        failure = { ...failure, file: result.file };
        minimized = result.minimized;
      }
      repros.push(
        await saveRepro({
          transform: options.transform,
          failure,
          dir: resolve(root, options.repro.dir ?? "comorph-repros"),
          ...(options.repro.transformImport === undefined
            ? {}
            : { transformImport: options.repro.transformImport }),
          minimized,
        }),
      );
    }
  }

  return {
    summary: {
      ...codebase.summary,
      failed: codebase.summary.failed + failedCommands.length,
      repros: repros.length,
    },
    files,
    diagnostics: [...codebase.diagnostics, ...commandDiagnostics],
    repros,
    commands,
  };
}

async function projectCommandStillFails(
  root: string,
  files: RunProjectResult["files"],
  candidate: ReproFailure["file"],
  command: ProjectCommand,
  options: RunProjectOptions,
): Promise<boolean> {
  const staged = await stageProject(root);
  try {
    await Promise.all(
      files
        .filter((file) => file.changed)
        .map((file) => writeFile(resolve(staged, file.path), file.output, "utf8")),
    );
    await writeFile(resolve(staged, candidate.path), candidate.output ?? candidate.source, "utf8");
    return !(await runCommand(command, staged, options)).passed;
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}

async function stageProject(root: string): Promise<string> {
  const staged = await mkdtemp(join(tmpdir(), "comorph-project-"));
  await cp(root, staged, {
    recursive: true,
    filter(source) {
      const name = basename(source);
      return name !== ".git" && name !== "node_modules";
    },
  });
  const nodeModules = join(root, "node_modules");
  try {
    if ((await lstat(nodeModules)).isDirectory()) {
      await symlink(nodeModules, join(staged, "node_modules"), "dir");
    }
  } catch {
    // Projects do not have to have dependencies installed.
  }
  return staged;
}

async function runCommand(
  input: ProjectCommand,
  executionRoot: string,
  options: RunProjectOptions,
): Promise<ProjectCommandResult> {
  const descriptor =
    typeof input === "string"
      ? { command: input, name: input }
      : { ...input, name: input.name ?? input.command };
  const cwd = resolve(executionRoot, descriptor.cwd ?? ".");
  if (!isInside(executionRoot, cwd)) {
    return {
      name: descriptor.name,
      command: descriptor.command,
      cwd,
      exitCode: null,
      stdout: "",
      stderr: "Project command cwd must stay inside the project root.",
      durationMs: 0,
      timedOut: false,
      passed: false,
    };
  }
  const timeoutMs = descriptor.timeoutMs ?? options.timeoutMs ?? 120_000;
  const startedAt = Date.now();

  return new Promise((resolveResult) => {
    const detached = process.platform !== "win32";
    const child = spawn(descriptor.command, {
      cwd,
      env: { ...process.env, ...options.env },
      shell: true,
      detached,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let timedOut = false;
    let forceTimer: NodeJS.Timeout | undefined;
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    const timer = setTimeout(() => {
      timedOut = true;
      terminateChild(child.pid, detached, "SIGTERM");
      forceTimer = setTimeout(() => terminateChild(child.pid, detached, "SIGKILL"), 250);
      forceTimer.unref();
    }, timeoutMs);
    timer.unref();
    child.on("error", (error) => stderr.push(Buffer.from(error.message)));
    child.on("close", (exitCode, signal) => {
      clearTimeout(timer);
      if (forceTimer !== undefined) clearTimeout(forceTimer);
      resolveResult({
        name: descriptor.name,
        command: descriptor.command,
        cwd,
        exitCode,
        ...(signal === null ? {} : { signal }),
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
        durationMs: Date.now() - startedAt,
        timedOut,
        passed: exitCode === 0 && !timedOut,
      });
    });
  });
}

function terminateChild(pid: number | undefined, detached: boolean, signal: NodeJS.Signals): void {
  if (pid === undefined) return;
  try {
    process.kill(detached ? -pid : pid, signal);
  } catch {
    // The command can exit between the timeout firing and the signal.
  }
}

function commandDiagnostic(command: ProjectCommandResult): Diagnostic {
  return {
    code: "project.command-failed",
    severity: "failed",
    message: `Project command "${command.name}" failed${
      command.timedOut ? " after timing out" : ` with exit code ${String(command.exitCode)}`
    }.`,
    ...(command.stderr.trim() || command.stdout.trim()
      ? { hint: command.stderr.trim() || command.stdout.trim() }
      : {}),
    confidence: "unsafe",
  };
}

function isInside(root: string, path: string): boolean {
  const pathFromRoot = relative(root, path);
  return !isAbsolute(pathFromRoot) && pathFromRoot !== ".." && !pathFromRoot.startsWith(`..${sep}`);
}
