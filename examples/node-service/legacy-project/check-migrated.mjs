import { readFile } from "node:fs/promises";

const source = await readFile(new URL("./repro-cases/dynamic-logger.ts", import.meta.url), "utf8");
if (source.includes("legacyLog")) {
  console.error("computed legacy logger call remains");
  process.exit(1);
}
