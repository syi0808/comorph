import { createRequire } from "node:module";
import jscodeshift from "jscodeshift";
import { beforeAll, bench, describe } from "vitest";
import { createOxcParser, runTransform } from "comorph";
import { transform as comorphTransform } from "./transforms/comorph.mjs";

const require = createRequire(import.meta.url);
const jscodeshiftTransform = require("./transforms/jscodeshift.cts");
const parser = createOxcParser();
const j = jscodeshift.withParser("ts");
const api = { j, jscodeshift: j, stats() { }, report() { } };
const fileCounts = parseFileCounts(process.env.BENCH_FILES);

for (const count of fileCounts) {
  describe(`${count} files`, () => {
    const files = createFixtures(count);

    beforeAll(async () => {
      await verify(files);
    });

    bench("comorph", async () => {
      return runTransform({
        transform: comorphTransform,
        parser,
        files,
      });
    });

    bench("jscodeshift", () => {
      return files.map((file) =>
        jscodeshiftTransform({ path: file.path, source: file.source }, api, {}),
      );
    });
  });
}

async function verify(files) {
  const comorphResult = await runTransform({
    transform: comorphTransform,
    parser,
    files,
  });
  if (comorphResult.diagnostics.length > 0) {
    throw new Error(`comorph verification failed: ${JSON.stringify(comorphResult.diagnostics)}`);
  }
  for (const file of comorphResult.files) {
    assertMigrated("comorph", file.output);
  }

  for (const file of files) {
    const output = jscodeshiftTransform({ path: file.path, source: file.source }, api, {});
    assertMigrated("jscodeshift", output);
  }
}

function assertMigrated(name, output) {
  if (typeof output !== "string" || output.includes("world:") || !output.includes("helloWorld:")) {
    throw new Error(`${name} produced an invalid migration result.`);
  }
}

function createFixtures(count) {
  return Array.from({ length: count }, (_, index) => ({
    path: `fixture-${index}.ts`,
    source: `import { defineConfig } from "vite";

const port = ${3000 + index};

export default defineConfig({
  plugins: [],
  hello: {
    name: "fixture-${index}",
    world: ${index % 2 === 0},
  },
  server: {
    host: "127.0.0.1",
    port,
  },
});
`,
  }));
}

function parseFileCounts(value) {
  if (!value) return [1, 100];
  const counts = value
    .split(",")
    .map((item) => Number.parseInt(item, 10))
    .filter((item) => Number.isSafeInteger(item) && item > 0);
  if (counts.length === 0) {
    throw new Error("BENCH_FILES must contain positive integers.");
  }
  return [...new Set(counts)];
}
