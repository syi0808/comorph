import { readFile } from "node:fs/promises";

const source = await readFile(new URL("./repro-cases/dynamic-config.ts", import.meta.url), "utf8");
if (source.includes("createLegacyConfig")) {
  console.error("legacy config API remains");
  process.exit(1);
}
