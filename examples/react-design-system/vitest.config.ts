import { defineProject } from "vitest/config";
import { sourceAliases } from "../../vitest.shared.js";

export default defineProject({
  resolve: { alias: sourceAliases },
  test: {
    name: "example:react-design-system",
    include: ["tests/**/*.test.ts", "comorph-repros/**/*.test.ts"],
    environment: "node",
  },
});
