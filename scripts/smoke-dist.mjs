import assert from "node:assert/strict";
import {
  call,
  capture,
  codemod,
  createOxcParser,
  object,
  runTransform,
} from "comorph";

const transform = codemod("distribution-smoke-test", ({ files }) => {
  files
    .ts()
    .find(call`configure(${capture.objectLike("config")})`)
    .edit(({ config }) => {
      object(config).set("enabled", true);
    });
});

const result = await runTransform({
  transform,
  parser: createOxcParser(),
  files: [{ path: "config.ts", source: "configure({});\n" }],
});

assert.equal(result.files[0]?.output, "configure({ enabled: true });\n");
assert.deepEqual(result.diagnostics, []);
