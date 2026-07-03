import { call, capture, codemod, object } from "comorph";

export default codemod("config-shape", ({ files }) => {
  files
    .jsLike()
    .find(call`${capture.callee("factory")}(${capture.objectLike("config")})`)
    .where(({ factory }) => factory.importedFrom("@acme/build-v1", "createLegacyConfig"))
    .edit(({ factory, config }) => {
      const editor = object(config);
      editor.movePaths({
        "server.host": "host",
        "server.port": "port",
      });
      editor.remove("server");

      factory.replaceImport({
        to: "@acme/build-v2",
        imported: "defineBuild",
        preserveLocalName: true,
      });
    });
});
