import type { CodemodModule } from "@comorph/core";
import type { ParserAdapter } from "@comorph/engine";
import type { Diagnostic } from "@comorph/types";

export interface CodemodAssertions {
  parseOutput?: boolean;
  idempotent?: boolean;
  noInternalError?: boolean;
}

export interface ReproOptions {
  save?: boolean;
  minimize?: boolean;
  dir?: string;
  transformImport?: string;
}

export interface RunCodebaseOptions {
  transform: CodemodModule;
  root: string;
  files?: string | readonly string[];
  ignore?: string | readonly string[];
  parser?: ParserAdapter<any>;
  assert?: CodemodAssertions;
  repro?: ReproOptions;
  write?: boolean;
}

export interface RunSummary {
  scanned: number;
  matched: number;
  changed: number;
  unchanged: number;
  skipped: number;
  review: number;
  failed: number;
  repros: number;
}

export interface RunFileResult {
  path: string;
  source: string;
  output: string;
  changed: boolean;
  matches: number;
  diagnostics: Diagnostic[];
}

export type ReproReason =
  | "internal-error"
  | "parse-output-failed"
  | "idempotent-failed"
  | "project-command-failed"
  | "manual";

export interface SavedRepro {
  path: string;
  reason: ReproReason;
  diagnostic?: Diagnostic;
  minimized: boolean;
}

export interface RunCodebaseResult {
  summary: RunSummary;
  files: RunFileResult[];
  diagnostics: Diagnostic[];
  repros: SavedRepro[];
}

export type ProjectCommand =
  | string
  | {
      name?: string;
      command: string;
      cwd?: string;
      timeoutMs?: number;
    };

export interface RunProjectOptions extends RunCodebaseOptions {
  commands?: readonly ProjectCommand[];
  packageManager?: "pnpm" | "npm" | "yarn" | "bun" | "auto";
  env?: Record<string, string>;
  timeoutMs?: number;
}

export interface ProjectCommandResult {
  name: string;
  command: string;
  cwd: string;
  exitCode: number | null;
  signal?: string;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  passed: boolean;
}

export interface RunProjectResult extends RunCodebaseResult {
  commands: ProjectCommandResult[];
}

export interface ReproFile {
  path: string;
  source: string;
  output?: string;
}

export interface ReproFailure {
  reason: ReproReason;
  file: ReproFile;
  name?: string;
  diagnostic?: Diagnostic;
  command?: ProjectCommandResult;
}

export interface SaveReproOptions {
  transform: CodemodModule;
  failure: ReproFailure;
  dir: string;
  transformImport?: string;
  minimized?: boolean;
}

export interface MinimizeReproOptions {
  transform: CodemodModule;
  file: ReproFile;
  failure: ReproFailure;
  parser?: ParserAdapter<any>;
  preservesFailure?: (candidate: ReproFile) => boolean | Promise<boolean>;
}

export interface MinimizedRepro {
  file: ReproFile;
  reason: ReproReason;
  minimized: boolean;
}

export interface WatchOptions<Result> {
  watch?: string | readonly string[];
  debounceMs?: number;
  onResult?: (result: Result) => void | Promise<void>;
  onError?: (error: unknown) => void;
}

export interface WatchHandle<Result> {
  readonly initial: Result;
  readonly latest: Result;
  close(): Promise<void>;
}

export type WatchCodebaseOptions = RunCodebaseOptions & WatchOptions<RunCodebaseResult>;
export type WatchProjectOptions = RunProjectOptions & WatchOptions<RunProjectResult>;
