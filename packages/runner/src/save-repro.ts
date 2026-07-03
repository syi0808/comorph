import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { assertionForReason } from "./minimize-repro.js";
import type { SaveReproOptions, SavedRepro } from "./types.js";

export async function saveRepro(options: SaveReproOptions): Promise<SavedRepro> {
  const dir = resolve(options.dir);
  await mkdir(dir, { recursive: true });
  const reason = options.failure.reason;
  const source = options.failure.file.source;
  const output = options.failure.file.output ?? source;
  const hash = createHash("sha256")
    .update(
      `${options.transform.name}\0${reason}\0${options.failure.file.path}\0${source}\0${
        options.failure.command?.command ?? ""
      }`,
    )
    .digest("hex")
    .slice(0, 10);
  const fileName = `${slug(reason)}-${hash}.test.ts`;
  const path = join(dir, fileName);
  const transformImport = options.transformImport ?? "../transform";
  const fixtureName = options.failure.name ?? `repro: ${reason} in ${options.failure.file.path}`;
  const assertions = assertionForReason(reason);
  const metadata = {
    reason,
    ...(options.failure.diagnostic === undefined
      ? {}
      : {
          diagnostic: {
            code: options.failure.diagnostic.code,
            severity: options.failure.diagnostic.severity,
            message: options.failure.diagnostic.message,
          },
        }),
    ...(options.failure.command === undefined
      ? {}
      : {
          command: {
            name: options.failure.command.name,
            command: options.failure.command.command,
            exitCode: options.failure.command.exitCode,
            timedOut: options.failure.command.timedOut,
          },
        }),
  };
  const expectation =
    output === source ? `  unchanged: true,\n` : `  output: ${serialize(output)},\n`;
  const content = `import { testCodemod } from "@comorph/test-utils";
import transform from ${serialize(transformImport)};

export const reproMetadata = ${JSON.stringify(metadata, undefined, 2)} as const;

testCodemod(transform, {
  name: ${serialize(fixtureName)},
  fileName: ${serialize(options.failure.file.path)},
  input: ${serialize(source)},
${expectation}  assert: ${JSON.stringify(assertions, undefined, 2).replaceAll("\n", "\n  ")},
});
`;
  try {
    await writeFile(path, content, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    if (!isAlreadyExistsError(error)) throw error;
  }
  return {
    path,
    reason,
    ...(options.failure.diagnostic === undefined ? {} : { diagnostic: options.failure.diagnostic }),
    minimized: options.minimized ?? false,
  };
}

function serialize(value: string): string {
  return JSON.stringify(value);
}

function slug(value: string): string {
  return value.replaceAll(/[^a-z0-9]+/giu, "-").replaceAll(/^-|-$/gu, "");
}

function isAlreadyExistsError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "EEXIST"
  );
}
