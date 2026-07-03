import { capture, codemod, imports, jsx, jsxChildren, jsxProps } from "comorph";
import type { JsxPropsCapture, ReferenceCapture } from "comorph";

function migrateStack(stack: ReferenceCapture, props: JsxPropsCapture): void {
  const editor = jsxProps(props);
  const direction = editor.take("direction").valueOrSkip();
  const spacing = editor.take("spacing").valueOrSkip();
  editor.set("axis", direction);
  editor.set("gap", spacing);

  const manager = imports();
  manager.removeNamed("Stack", "@acme/ui-v1");
  manager.addNamed("Flex", "@acme/ui-v2", stack.name());
}

export default codemod("stack-layout", ({ files }) => {
  files
    .tsx()
    .find(
      jsx`<${capture.reference("stack", {
        kind: "identifier",
      })} ${capture.props("props")} />`,
    )
    .where(({ stack }) => stack.importedFrom("@acme/ui-v1", "Stack"))
    .edit(({ stack, props }) => migrateStack(stack, props));

  files
    .tsx()
    .find(
      jsx`<${capture.reference("stack", {
        kind: "identifier",
      })} ${capture.props("props")}>{${capture.many("children")}}</${capture.reference(
        "closingStack",
        {
          kind: "identifier",
        },
      )}>`,
    )
    .where(
      ({ stack, closingStack }) =>
        stack.name() === closingStack.name() &&
        stack.importedFrom("@acme/ui-v1", "Stack") &&
        closingStack.importedFrom("@acme/ui-v1", "Stack"),
    )
    .edit(({ stack, props }) => migrateStack(stack, props));

  files
    .tsx()
    .find(jsx`<LegacyPanel>{${capture.many("children")}}</LegacyPanel>`)
    .where(
      ({ children }) =>
        !children.items.some(
          (child) =>
            child.kind() === "JSXElement" && /^<LayoutItem(?:\s|>)/u.test(child.text().trimStart()),
        ),
    )
    .edit(({ children }) => {
      const panel = children.items[0]?.parent();
      if (panel === undefined) return;
      const editor = jsxChildren(panel);
      const firstIndex = children.items.findIndex(
        (child) => child.kind() !== "JSXText" || child.text().trim().length > 0,
      );
      const first = editor.get(firstIndex);
      if (first !== undefined) {
        editor.set(firstIndex, jsx`<LayoutItem>${first}</LayoutItem>`);
      }
    });
});
