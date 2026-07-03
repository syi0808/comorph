import { capture, codemod, imports, jsx, jsxProps } from "comorph";

export default codemod("button-props", ({ files }) => {
  files
    .tsx()
    .find(jsx`<Button ${capture.props("props")} />`)
    .edit(({ props }) => {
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
      manager.addNamed("ActionButton", "@acme/ui-v2", "Button");
    });
});
