import { codemod, func, identifier, stmt } from "comorph";
import type { FunctionNode } from "comorph";

export default codemod("middleware-signature", ({ files }) => {
  files
    .language("typescript")
    .findNode({ kind: "FunctionDeclaration" })
    .where(({ node }) => {
      const fn = node.as<FunctionNode>("FunctionDeclaration");
      return fn?.name()?.text() === "legacyMiddleware";
    })
    .edit(({ node, review }) => {
      const editor = func(node);
      const params = editor.params();
      if (params.get(2)?.text() !== "next") {
        review("Expected the third middleware parameter to be next.");
      }
      editor.rename("requestContextMiddleware");
      params.remove(2);
      params.append(identifier("context"));
      editor.body().prepend(stmt`context.startedAt = Date.now();`);
      void editor.isAsync();
      void editor.isGenerator();
    });

  files
    .ts()
    .findNode({ kind: "CallExpression" })
    .where(({ node }) => node.text() === "next()")
    .edit(({ node }) => node.replaceWith(stmt`context.next()`));
});
