import { call, capture, codemod, imports, object } from "comorph";

export default codemod("config-shape", ({ files }) => {
  files
    .jsLike()
    .find(
      call`${capture.reference("factory", {
        kind: "call-callee",
      })}(${capture.objectLike("config")})`,
    )
    .where(
      ({ factory }) =>
        factory.importedFrom("@acme/build-v1", "createLegacyConfig") &&
        factory.binding()?.importBinding()?.kind === "named",
    )
    .edit(({ factory, config }) => {
      const editor = object(config);
      const host = editor.get("server.host").valueOrSkip();
      const port = editor.get("server.port").valueOrSkip();
      editor.set("host", host);
      editor.set("port", port);
      editor.remove("server");

      const manager = imports();
      manager.removeNamed("createLegacyConfig", "@acme/build-v1");
      manager.addNamed("defineBuild", "@acme/build-v2", factory.name());
    });
});
