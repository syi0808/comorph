import configShape from "./config-shape.js";
import pluginOptions from "./plugin-options.js";

export const codemods = [configShape, pluginOptions] as const;
