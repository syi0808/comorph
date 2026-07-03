import { call, callValue, capture, codemod, exportDecl, imports, literal } from "comorph";
import type { CallNode, ExportDeclarationNode } from "comorph";

export default codemod("logger-api", ({ files }) => {
  files
    .ts()
    .find(
      call`${capture.reference("logger", {
        kind: "call-callee",
      })}(${capture.args("args")})`,
    )
    .where(
      ({ logger }) =>
        logger.importedFrom("@acme/logger-v1", "legacyLog") &&
        logger.binding()?.importBinding()?.kind === "named",
    )
    .edit(({ logger, args }) => {
      const typedCall = logger.parent()?.as<CallNode>("CallExpression");
      if (typedCall !== undefined) {
        void typedCall.callee();
        void typedCall.args();
        void typedCall.isCalled(logger.name());
        void typedCall.importedFrom("@acme/logger-v1", "legacyLog");
      }
      const message = args.at(0) ?? literal("unknown");
      const details = args.at(1) ?? literal(null);
      logger
        .parent()
        ?.replaceWith(callValue("logEvent", [message, details, ...args.items.slice(2)]));

      const manager = imports();
      manager.removeNamed("legacyLog", "@acme/logger-v1");
      manager.addNamed("logEvent", "@acme/logger-v2");
    });

  files
    .ts()
    .find(
      exportDecl`export { ${capture.reference("legacyExport", {
        expectedName: "legacyLog",
        kind: "export-specifier",
      })} } from "@acme/logger-v1";`,
    )
    .edit(({ legacyExport }) => {
      const declaration = legacyExport
        ?.parent()
        ?.parent()
        ?.as<ExportDeclarationNode>("ExportNamedDeclaration");
      void declaration?.source();
      void declaration?.specifiers();
      declaration?.replaceWith(exportDecl`export { logEvent } from "@acme/logger-v2";`);
    });
});
