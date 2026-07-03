import assert from "node:assert/strict";
import {
  arrayElements,
  arrayValue,
  call,
  callArgs,
  capture,
  codemod,
  createOxcParser,
  func,
  imports,
  jsxProps,
  object,
  runTransform,
} from "../packages/comorph/dist/index.mjs";

for (const exported of [arrayElements, arrayValue, callArgs, func, imports, jsxProps]) {
  assert.equal(typeof exported, "function");
}

const transform = codemod("distribution-smoke-test", ({ files }) => {
  files
    .ts()
    .find(call`${capture.reference("configure")}(${capture.objectLike("config")})`)
    .where(({ configure }) => configure.importedFrom("config-kit", "configure"))
    .edit(({ config }) => {
      object(config).set("enabled", true);
    });
});

const result = await runTransform({
  transform,
  parser: createOxcParser(),
  files: [
    {
      path: "config.ts",
      source: 'import { configure } from "config-kit";\nconfigure({});\n',
    },
  ],
});

assert.equal(
  result.files[0]?.output,
  'import { configure } from "config-kit";\nconfigure({ enabled: true });\n',
);
assert.deepEqual(result.diagnostics, []);
