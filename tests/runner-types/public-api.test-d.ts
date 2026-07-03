import { codemod } from "comorph";
import { runCodebase, runProject, watchCodebase, watchProject } from "@comorph/runner";
import type { RunCodebaseResult, RunProjectResult, WatchHandle } from "@comorph/runner";
import { runFixture, testCodemod } from "@comorph/test-utils";
import type { CodemodFixture } from "@comorph/test-utils";

type Equal<Left, Right> =
  (<Value>() => Value extends Left ? 1 : 2) extends <Value>() => Value extends Right ? 1 : 2
    ? true
    : false;

declare function expectType<_Condition extends true>(): void;

const transform = codemod("test environment types", () => {});
const fixture = {
  name: "fixture",
  input: "target(1);",
  output: "target(2);",
  assert: {
    parseOutput: true,
    idempotent: true,
    noInternalError: true,
  },
} satisfies CodemodFixture;
testCodemod(transform, fixture);
const fixtureResult = runFixture(transform, fixture);
expectType<Equal<typeof fixtureResult, Promise<import("comorph").RunTransformResult>>>();

const codebaseResult = runCodebase({
  transform,
  root: ".",
  files: "**/*.ts",
  assert: fixture.assert,
});
expectType<Equal<typeof codebaseResult, Promise<RunCodebaseResult>>>();

const projectResult = runProject({
  transform,
  root: ".",
  commands: ["pnpm typecheck"],
});
expectType<Equal<typeof projectResult, Promise<RunProjectResult>>>();

const codebaseWatch = watchCodebase({ transform, root: "." });
const projectWatch = watchProject({ transform, root: "." });
expectType<Equal<typeof codebaseWatch, Promise<WatchHandle<RunCodebaseResult>>>>();
expectType<Equal<typeof projectWatch, Promise<WatchHandle<RunProjectResult>>>>();
