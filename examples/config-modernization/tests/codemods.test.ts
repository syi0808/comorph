import { runFixture, testCodemod } from "@comorph/test-utils";
import { describe, expect, it } from "vitest";
import configShape from "../codemods/config-shape.js";
import pluginOptions from "../codemods/plugin-options.js";
import { dryRunConfig, inspectConfigSource } from "../dev/environment.js";

const assertions = {
  parseOutput: true,
  idempotent: true,
  noInternalError: true,
} as const;

testCodemod(configShape, {
  name: "moves the legacy server configuration",
  fileName: "src/build.ts",
  input: `
    import { createLegacyConfig } from "@acme/build-v1";
    export default createLegacyConfig({
      server: { host: "localhost", port: 3000 },
    });
  `,
  output: `
    import { defineBuild as createLegacyConfig } from "@acme/build-v2";

    export default createLegacyConfig({
      host: "localhost",
      port: 3000,
    });
  `,
  assert: assertions,
});

testCodemod(configShape, {
  name: "supports aliased factories and preserves unrelated configuration",
  fileName: "src/build.ts",
  input: `
    import { createLegacyConfig as buildConfig } from "@acme/build-v1";
    export default buildConfig({
      mode: "production",
      server: { port: 8080, host: "0.0.0.0" },
      sourceMap: true,
    });
  `,
  output: `
    import { defineBuild as buildConfig } from "@acme/build-v2";

    export default buildConfig({
      mode: "production",
      host: "0.0.0.0",
      sourceMap: true,
      port: 8080,
    });
  `,
  assert: assertions,
});

testCodemod(configShape, {
  name: "ignores an unrelated local factory with the legacy name",
  fileName: "src/local.ts",
  input: `
    const createLegacyConfig = (value) => value;
    createLegacyConfig({ server: { host: "local", port: 1 } });
  `,
  unchanged: true,
  assert: assertions,
});

testCodemod(pluginOptions, {
  name: "combines legacy plugin arguments",
  fileName: "src/build.ts",
  input: `
    import { legacyPlugin } from "@acme/build-v1";
    const plugin = legacyPlugin("audit", { verbose: true });
  `,
  output: `
    import { definePlugin } from "@acme/build-v2";

    const plugin = definePlugin({ name: "audit", options: { verbose: true } });
  `,
  assert: assertions,
});

testCodemod(pluginOptions, {
  name: "migrates aliases, repeated calls, and trailing arguments",
  fileName: "src/plugins.ts",
  input: `
    import { legacyPlugin as plugin } from "@acme/build-v1";
    const audit = plugin("audit", { verbose: true }, runtime);
    const metrics = plugin(getName(), getOptions());
  `,
  output: `
    import { definePlugin } from "@acme/build-v2";

    const audit = definePlugin({ name: "audit", options: { verbose: true } }, runtime);
    const metrics = definePlugin({ name: getName(), options: getOptions() });
  `,
  assert: assertions,
});

describe("config development environment", () => {
  it("supports direct and codebase dry-runs", async () => {
    const direct = await inspectConfigSource(
      'import { createLegacyConfig } from "@acme/build-v1";\n' +
        "createLegacyConfig({ server: { host: 'x', port: 1 } });",
    );
    expect(direct.diagnostics).toEqual([]);
    expect(direct.files[0]?.changed).toBe(true);

    const fixture = await runFixture(configShape, {
      name: "fixture API",
      fileName: "src/build.ts",
      input:
        'import { createLegacyConfig } from "@acme/build-v1";\n' +
        "createLegacyConfig({ server: { host: 'x', port: 1 } });",
      output: "",
    });
    expect(fixture.files[0]?.changed).toBe(true);

    const result = await dryRunConfig();
    expect(result.summary.changed).toBe(1);
  });
});
