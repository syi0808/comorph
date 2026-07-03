import { createLegacyConfig, legacyPlugin } from "@acme/build-v1";

export default createLegacyConfig({
  server: {
    host: "0.0.0.0",
    port: 3000,
  },
  plugins: [legacyPlugin("audit", { verbose: true })],
});
