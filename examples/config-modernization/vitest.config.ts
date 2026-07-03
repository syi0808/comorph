import { defineProject } from "vitest/config";
import { sourceAliases } from "../../vitest.shared.js";

export default defineProject({
  resolve: { alias: sourceAliases },
  test: {
    name: "example:config-modernization",
    include: ["tests/**/*.test.ts", "comorph-repros/**/*.test.ts"],
    environment: "node",
  },
});
