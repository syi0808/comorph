import { capture, codemod, imports, jsx, jsxProps } from "comorph";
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

  const manager = imports();
  manager.removeNamed("Button", "@acme/ui-v1");
  manager.addNamed("ActionButton", "@acme/ui-v2", button.name());
}

export default codemod("button-props", ({ files }) => {
  files
    .tsx()
    .find(
      jsx`<${capture.reference("button", {
        kind: "identifier",
      })} ${capture.props("props")} />`,
    )
    .where(({ button }) => button.importedFrom("@acme/ui-v1", "Button"))
    .edit(({ button, props }) => migrateButton(button, props));

  files
    .tsx()
    .find(
      jsx`<${capture.reference("button", {
        kind: "identifier",
      })} ${capture.props("props")}>{${capture.many("children")}}</${capture.reference(
        "closingButton",
        {
          kind: "identifier",
        },
      )}>`,
    )
    .where(
      ({ button, closingButton }) =>
        button.name() === closingButton.name() &&
        button.importedFrom("@acme/ui-v1", "Button") &&
        closingButton.importedFrom("@acme/ui-v1", "Button"),
    )
    .edit(({ button, props }) => migrateButton(button, props));
});
