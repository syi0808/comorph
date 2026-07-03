import { callArgs, callValue, codemod, exportDecl, imports, literal, policy } from "comorph";
import type {
  CallNode,
  ExportDeclarationNode,
  ImportDeclarationNode,
  MemberNode,
  VariableDeclarationNode,
} from "comorph";

export default codemod("logger-api", ({ files }) => {
  const jsCollection = files
    .js()
    .use(policy.conservative)
    .findAll({ kind: "ExpressionStatement" })
    .filter((node) => node.text().includes("legacy"))
    .map((node) => node.parent() ?? node);
  void jsCollection.first();
  void jsCollection.at(0);
  jsCollection.replaceWith((node) => node);

  files
    .jsx()
    .findAll({ kind: "ExpressionStatement" })
    .filter((node) => node.text() === "obsolete();")
    .remove();

  files
    .ts()
    .findNode({ kind: "CallExpression" })
    .where(({ node }) => node.text().startsWith("legacyLog("))
    .edit(({ node }) => {
      const call = node.as<CallNode>("CallExpression");
      if (call !== undefined) {
        void call.callee();
        void call.args();
        void call.isCalled("legacyLog");
        void call.importedFrom("@acme/logger-v1", "legacyLog");
      }
      const args = callArgs(node);
      const message = args.get(0) ?? literal("unknown");
      const details = args.get(1) ?? literal(null);
      node.replaceWith(callValue("logEvent", [message, details]));

      const manager = imports();
      manager.removeNamed("legacyLog", "@acme/logger-v1");
      manager.addNamed("logEvent", "@acme/logger-v2");
    });

  files
    .ts()
    .findNode({ kind: "ExportNamedDeclaration" })
    .where(({ node }) => node.text() === 'export { legacyLog } from "@acme/logger-v1";')
    .edit(({ node }) => {
      const declaration = node.as<ExportDeclarationNode>("ExportNamedDeclaration");
      void declaration?.source();
      void declaration?.specifiers();
      node.replaceWith(exportDecl`export { logEvent } from "@acme/logger-v2";`);
    });

  files
    .ts()
    .findAll({ kind: "MemberExpression" })
    .filter((node) => node.text().startsWith("details."))
    .forEach((node) => {
      const member = node.as<MemberNode>("MemberExpression");
      void member?.object();
      void member?.property();
      void member?.computed();
      void member?.path();
    });

  files
    .ts()
    .findNode({ kind: "VariableDeclaration" })
    .edit(({ node }) => {
      const declaration = node.as<VariableDeclarationNode>("VariableDeclaration");
      void declaration?.declarationKind();
      void declaration?.declarators();
    });

  files
    .ts()
    .findNode({ kind: "ImportDeclaration" })
    .edit(({ node }) => {
      const declaration = node.as<ImportDeclarationNode>("ImportDeclaration");
      void declaration?.source();
      void declaration?.specifiers();
    });
});
