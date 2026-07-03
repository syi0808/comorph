import { callArgs, codemod, imports, object } from "comorph";

export default codemod("config-shape", ({ files }) => {
  files
    .jsLike()
    .findNode({ kind: "CallExpression" })
    .where(({ node }) => node.text().startsWith("createLegacyConfig("))
    .edit(({ node, skip }) => {
      const config = callArgs(node).get(0);
      if (config === undefined) return skip("createLegacyConfig has no argument");
      const editor = object(config);
      const host = editor.get("server.host").valueOrSkip();
      const port = editor.get("server.port").valueOrSkip();
      editor.set("host", host);
      editor.set("port", port);
      editor.remove("server");

      const manager = imports();
      manager.removeNamed("createLegacyConfig", "@acme/build-v1");
      manager.addNamed("defineBuild", "@acme/build-v2", "createLegacyConfig");
    });
});
