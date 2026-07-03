import { createLegacyConfig as buildConfig, legacyPlugin as plugin } from "@acme/build-v1";

const preview = buildConfig({
  mode: "development",
  server: { port: 4173, host: "127.0.0.1" },
});

export default buildConfig({
  mode: "production",
  server: {
    host: "0.0.0.0",
    port: 3000,
  },
  plugins: [
    plugin("audit", { verbose: true }),
    plugin(resolvePluginName(), loadPluginOptions(), preview),
  ],
});
