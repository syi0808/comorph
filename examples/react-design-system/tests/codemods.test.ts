import { testCodemod } from "@comorph/test-utils";
import buttonProps from "../codemods/button-props.js";
import stackLayout from "../codemods/stack-layout.js";

const assertions = {
  parseOutput: true,
  idempotent: true,
  noInternalError: true,
} as const;

testCodemod(buttonProps, {
  name: "moves Button props and package imports",
  fileName: "src/Button.tsx",
  input: `
    import { Button } from "@acme/ui-v1";
    export const Save = () => <Button color="primary" disabled />;
  `,
  output: `
    import { ActionButton as Button } from "@acme/ui-v2";

    export const Save = () => <Button tone="brand" />;
  `,
  assert: assertions,
});

testCodemod(stackLayout, {
  name: "moves Stack layout props and wraps its first child",
  fileName: "src/Layout.tsx",
  input: `
    import { Stack } from "@acme/ui-v1";
    export const Layout = () => (
      <>
        <Stack direction="row" spacing={2} />
        <LegacyPanel><span>content</span></LegacyPanel>
      </>
    );
  `,
  output: `
    import { Flex as Stack } from "@acme/ui-v2";

    export const Layout = () => (
      <>
        <Stack axis="row" gap={2} />
        <LegacyPanel><LayoutItem><span>content</span></LayoutItem></LegacyPanel>
      </>
    );
  `,
  assert: assertions,
});
