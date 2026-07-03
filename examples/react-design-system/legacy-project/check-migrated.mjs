import { readFile } from "node:fs/promises";

const source = await readFile(new URL("./repro-cases/DynamicButton.tsx", import.meta.url), "utf8");
if (source.includes("UI.Button")) {
  console.error("namespaced legacy component remains");
  process.exit(1);
}
