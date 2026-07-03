import { capture, codemod, decl, expr, func, identifier, stmt } from "comorph";

export default codemod("middleware-signature", ({ files }) => {
  const legacyMiddleware = decl`function legacyMiddleware(
    ${capture.identifier("request")},
    ${capture.identifier("response")},
    ${capture.identifier("next")}
  ) {
    ${capture.body("body")}
  }`;

  files
    .language("typescript")
    .find(legacyMiddleware)
    .edit(({ request, next }) => {
      const middleware = request.parent();
      if (middleware === undefined) return;
      const editor = func(middleware);
      const params = editor.params();
      for (const reference of next.binding()?.references() ?? []) {
        reference.replaceWith(expr`context.next`);
      }
      editor.rename("requestContextMiddleware");
      params.remove(2);
      params.append(identifier("context"));
      editor.body().prepend(stmt`context.startedAt = Date.now();`);
      void editor.isAsync();
      void editor.isGenerator();
    });
});
