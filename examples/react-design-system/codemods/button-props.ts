import { capture, codemod, jsx, jsxProps } from "comorph";
import type { JsxPropsCapture, ReferenceCapture } from "comorph";

function migrateButton(button: ReferenceCapture, props: JsxPropsCapture): void {
  const editor = jsxProps(props);
  const color = editor.take("color").valueOrSkip();
  editor.set(
    "tone",
    color.mapString({
      primary: "brand",
      secondary: "accent",
    }),
  );
  editor.remove("disabled");

  button.replaceImport({
    to: "@acme/ui-v2",
    imported: "ActionButton",
    preserveLocalName: true,
  });
}

export default codemod("button-props", ({ files }) => {
  files
    .tsx()
    .find(jsx.element`<${capture.jsxTag("button")} ${capture.props("props")}>`)
    .where(({ button }) => button.importedFrom("@acme/ui-v1", "Button"))
    .edit(({ button, props }) => migrateButton(button, props));
});
