import { codemod, imports, jsx, jsxChildren } from "comorph";

export default codemod("stack-layout", ({ files }) => {
  files
    .tsx()
    .findNode({ kind: "JSXElement" })
    .where(({ node }) => node.text() === '<Stack direction="row" spacing={2} />')
    .edit(({ node }) => {
      node.replaceWith(jsx`<Stack axis="row" gap={2} />`);
      const manager = imports();
      manager.removeNamed("Stack", "@acme/ui-v1");
      manager.addNamed("Flex", "@acme/ui-v2", "Stack");
    });

  files
    .tsx()
    .findNode({ kind: "JSXElement" })
    .where(
      ({ node }) =>
        node.text().startsWith("<LegacyPanel>") && !node.text().includes("<LayoutItem>"),
    )
    .edit(({ node }) => {
      const children = jsxChildren(node);
      const first = children.get(0);
      if (first !== undefined) {
        children.set(0, jsx`<LayoutItem>${first}</LayoutItem>`);
      }
    });
});
