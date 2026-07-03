import { call, callValue, capture, codemod, imports, objectValue } from "comorph";

export default codemod("plugin-options", ({ files }) => {
  files
    .ts()
    .find(
      call`${capture.reference("plugin", {
        kind: "call-callee",
      })}(${capture.args("args")})`,
    )
    .where(
      ({ plugin }) =>
        plugin.importedFrom("@acme/build-v1", "legacyPlugin") &&
        plugin.binding()?.importBinding()?.kind === "named",
    )
    .edit(({ plugin, args, diagnostic }) => {
      const name = args.at(0);
      const options = args.at(1);
      if (name === undefined || options === undefined) {
        diagnostic({
          code: "edit.plugin-args",
          severity: "review",
          message: "legacyPlugin requires a name and options object.",
          confidence: "needs-review",
        });
        return;
      }

      const extraOptions = args.items.slice(2);
      plugin
        .parent()
        ?.replaceWith(callValue("definePlugin", [objectValue({ name, options }), ...extraOptions]));
      const manager = imports();
      manager.removeNamed("legacyPlugin", "@acme/build-v1");
      manager.addNamed("definePlugin", "@acme/build-v2");
    });
});
