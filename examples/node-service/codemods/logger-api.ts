import { call, capture, codemod, exportDecl, literal } from "comorph";
import type { ExportDeclarationNode } from "comorph";

export default codemod("logger-api", ({ files }) => {
  files
    .ts()
    .find(call`${capture.callee("logger")}(${capture.args("args")})`)
    .where(({ logger }) => logger.importedFrom("@acme/logger-v1", "legacyLog"))
    .edit(({ logger, args }) => {
      logger.replaceName("logEvent");
      args.setDefault(0, literal("unknown"));
      args.setDefault(1, literal(null));
      void args.rest(2);
      logger.replaceImport({
        to: "@acme/logger-v2",
        imported: "logEvent",
      });
    });

  files
    .ts()
    .find(exportDecl`export { ${capture.exportSpecifier("legacyLog")} } from "@acme/logger-v1";`)
    .edit(({ target }) => {
      const declaration = target.as<ExportDeclarationNode>("ExportNamedDeclaration");
      void declaration?.source();
      void declaration?.specifiers();
      target.replaceWith(exportDecl`export { logEvent } from "@acme/logger-v2";`);
    });
});
