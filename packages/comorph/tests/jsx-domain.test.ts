import {
  capture,
  codemod,
  createOxcParser,
  jsx,
  jsxChildren,
  jsxProps,
  runTransform,
} from "comorph";
import { describe, expect, it } from "vitest";

describe("JSX props domain", () => {
  it("takes, maps, sets, and removes static props", async () => {
    const transform = codemod("jsx-props", ({ files }) => {
      files
        .tsx()
        .find(jsx`<Button ${capture.props("props")} />`)
        .edit(({ props }) => {
          const editor = jsxProps(props);
          const color = editor.take("color").valueOrSkip();
          editor.set(
            "variant",
            color.mapString({
              default: "text",
              primary: "contained",
            }),
          );
          editor.remove("disabled");
        });
    });

    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [
        {
          path: "input.tsx",
          source: 'const view = <Button color="default" disabled />;\n',
        },
      ],
    });

    expect(result.files[0]?.output).toBe('const view = <Button variant="text" />;\n');
  });

  it.each([
    ["<Button color={color} />", "jsx.dynamic"],
    ['<Button color="default" {...props} />', "jsx.spread"],
    ['<Button color="default" color="primary" />', "jsx.ambiguous"],
  ])("reviews unsafe prop input %s", async (element) => {
    const transform = codemod("unsafe-jsx", ({ files }) => {
      files
        .tsx()
        .find(jsx`<Button ${capture.props("props")} />`)
        .edit(({ props }) => {
          const color = jsxProps(props).take("color").valueOrSkip();
          jsxProps(props).set("variant", color);
        });
    });

    const source = `const view = ${element};\n`;
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.tsx", source }],
    });

    expect(result.files[0]?.output).toBe(source);
    expect(result.diagnostics).toMatchSnapshot();
  });

  it("rolls back a take when the target prop already exists", async () => {
    const transform = codemod("jsx-target", ({ files }) => {
      files
        .tsx()
        .find(jsx`<Button ${capture.props("props")} />`)
        .edit(({ props }) => {
          const editor = jsxProps(props);
          const color = editor.take("color").valueOrSkip();
          editor.set("variant", color);
        });
    });
    const source = 'const view = <Button color="default" variant="contained" />;\n';
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.tsx", source }],
    });

    expect(result.files[0]?.output).toBe(source);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "jsx.target-exists",
          "confidence": "needs-review",
          "file": "input.tsx",
          "message": "JSX prop "variant" already exists.",
          "severity": "review",
        },
      ]
    `);
  });

  it("edits JSX children", async () => {
    const transform = codemod("jsx-children", ({ files }) => {
      files
        .tsx()
        .findNode({ kind: "JSXElement" })
        .where(({ node }) => node.text().startsWith("<Box>"))
        .edit(({ node }) => {
          const children = jsxChildren(node);
          children.take(1);
          children.set(0, jsx`<C />`);
          children.append(jsx`<D />`);
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.tsx", source: "const view = <Box><A /><B /></Box>;" }],
    });
    expect(result.files[0]?.output).toBe("const view = <Box><C /><D /></Box>;");
  });

  it("reads boolean props, ignores missing removals, and writes false", async () => {
    const transform = codemod("jsx-values", ({ files }) => {
      files
        .tsx()
        .find(jsx`<Button ${capture.props("props")} />`)
        .edit(({ props }) => {
          const editor = jsxProps(props);
          expect(editor.has("disabled")).toBe(true);
          expect(editor.has("missing")).toBe(false);
          expect(editor.get("disabled").valueOrSkip().source).toBe("true");
          editor.remove("missing");
          editor.set("active", false);
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.tsx", source: "<Button disabled />;" }],
    });
    expect(result.files[0]?.output).toBe("<Button disabled active={false} />;");
  });

  it("reviews missing string mappings", async () => {
    const source = '<Button color="unknown" />;';
    const transform = codemod("jsx-map", ({ files }) => {
      files
        .tsx()
        .find(jsx`<Button ${capture.props("props")} />`)
        .edit(({ props }) => {
          jsxProps(props).get("color").valueOrSkip().mapString({ known: "value" });
        });
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.tsx", source }],
    });
    expect(result.files[0]?.output).toBe(source);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "jsx.dynamic",
          "confidence": "needs-review",
          "file": "input.tsx",
          "message": "No JSX value mapping exists for "unknown".",
          "severity": "review",
        },
      ]
    `);
  });

  it("rejects children appended to self-closing elements", async () => {
    const source = "const view = <Box />;";
    const transform = codemod("jsx-self-closing", ({ files }) => {
      files
        .tsx()
        .findNode({ kind: "JSXElement" })
        .edit(({ node }) => jsxChildren(node).append(jsx`<Child />`));
    });
    const result = await runTransform({
      transform,
      parser: createOxcParser(),
      files: [{ path: "input.tsx", source }],
    });
    expect(result.files[0]?.output).toBe(source);
    expect(result.diagnostics).toMatchInlineSnapshot(`
      [
        {
          "code": "engine.internal-error",
          "confidence": "unsafe",
          "file": "input.tsx",
          "message": "Self-closing JSX elements cannot receive children.",
          "severity": "failed",
        },
      ]
    `);
  });
});
