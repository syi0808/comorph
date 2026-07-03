import { callArgs, callValue, codemod, imports, objectValue } from "comorph";

export default codemod("plugin-options", ({ files }) => {
  files
    .ts()
    .findNode({ kind: "CallExpression" })
    .where(({ node }) => node.text().startsWith("legacyPlugin("))
    .edit(({ node, diagnostic }) => {
      const editor = callArgs(node);
      const name = editor.get(0);
      const options = editor.get(1);
      if (name === undefined || options === undefined) {
        diagnostic({
          code: "edit.plugin-args",
          severity: "review",
          message: "legacyPlugin requires a name and options object.",
          confidence: "needs-review",
        });
        return;
      }

      node.replaceWith(callValue("definePlugin", [objectValue({ name, options })]));
      const manager = imports();
      manager.removeNamed("legacyPlugin", "@acme/build-v1");
      manager.addNamed("definePlugin", "@acme/build-v2");
    });
});
