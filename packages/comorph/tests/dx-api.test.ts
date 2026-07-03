import {
  call,
  capture,
  codemod,
  createOxcParser,
  jsx,
  literal,
  object,
  runTransform,
  stmt,
} from "comorph";
import { describe, expect, it } from "vitest";

describe("DX API", () => {
  it("edits a captured callee and argument list directly", async () => {
    const transform = codemod("logger", ({ files }) => {
      files
        .ts()
        .find(call`${capture.callee("logger")}(${capture.args("args")})`)
        .where(({ logger }) => logger.importedFrom("@acme/logger-v1", "legacyLog"))
        .edit(({ logger, args }) => {
          logger.replaceName("logEvent");
          args.setDefault(0, literal("unknown"));
          args.setDefault(1, literal(null));
          logger.replaceImport({
            to: "@acme/logger-v2",
            imported: "logEvent",
          });
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: 'import { legacyLog } from "@acme/logger-v1";\nlegacyLog();\n',
        },
      ],
    });

    expect(result.diagnostics).toEqual([]);
    expect(result.files[0]?.output).toBe(
      'import { logEvent } from "@acme/logger-v2";\nlogEvent("unknown", null);\n',
    );
  });

  it("keeps the local JSX name while replacing its import", async () => {
    const transform = codemod("button", ({ files }) => {
      files
        .tsx()
        .find(jsx.element`<${capture.jsxTag("button")} ${capture.props("props")}>`)
        .where(({ button }) => button.importedFrom("@acme/ui-v1", "Button"))
        .edit(({ button }) => {
          button.replaceImport({
            to: "@acme/ui-v2",
            imported: "ActionButton",
            preserveLocalName: true,
          });
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.tsx",
          source:
            'import { Button } from "@acme/ui-v1";\nconst a = <Button />;\nconst b = <Button>Go</Button>;\n',
        },
      ],
    });

    expect(result.files[0]?.output).toBe(
      'import { ActionButton as Button } from "@acme/ui-v2";\nconst a = <Button />;\nconst b = <Button>Go</Button>;\n',
    );
  });

  it("exposes the top-level match as target", async () => {
    const transform = codemod("remove-console", ({ files }) => {
      files
        .ts()
        .find(stmt`console.log(${capture.args("args")});`)
        .edit(({ target }) => target.remove());
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: 'console.log("remove");\nkeep();\n' }],
    });

    expect(result.files[0]?.output).toBe("\nkeep();\n");
  });

  it("supports the complete argument list edit contract", async () => {
    const kinds: string[] = [];
    const transform = codemod("arguments", ({ files }) => {
      files
        .ts()
        .find(call`run(${capture.args("args")})`)
        .edit(({ args }) => {
          args.set(0, literal("first"));
          kinds.push(args.replace(1, literal("second")).kind);
          args.append(literal("last"));
          kinds.push(args.remove(2).kind, args.remove(20).kind);
          expect(args.rest(1).map((item) => item.text())).toEqual(["2", "3"]);
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.ts", source: "run(1, 2, 3);\n" }],
    });

    expect(kinds).toEqual(["ok", "ok", "missing"]);
    expect(result.files[0]?.output).toBe('run("first", "second", "last");\n');
  });

  it("moves object paths through domain sugar", async () => {
    const transform = codemod("config", ({ files }) => {
      files
        .ts()
        .find(call`configure(${capture.objectLike("config")})`)
        .edit(({ config }) => {
          object(config).movePaths({
            "server.host": "host",
            "server.port": "port",
          });
          object(config).remove("server");
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.ts",
          source: 'configure({ server: { host: "localhost", port: 3000 } });\n',
        },
      ],
    });

    expect(result.diagnostics).toEqual([]);
    expect(result.files[0]?.output).toBe('configure({ host: "localhost", port: 3000 });\n');
  });
});
