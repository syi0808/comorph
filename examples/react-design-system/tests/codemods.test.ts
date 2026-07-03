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

testCodemod(buttonProps, {
  name: "supports aliased buttons and arbitrary prop ordering",
  fileName: "src/Actions.tsx",
  input: `
    import { Button as LegacyButton } from "@acme/ui-v1";
    export const Actions = () => (
      <LegacyButton aria-label="save" disabled color="secondary" size="large">
        Save
      </LegacyButton>
    );
  `,
  output: `
    import { ActionButton as LegacyButton } from "@acme/ui-v2";

    export const Actions = () => (
      <LegacyButton aria-label="save" size="large" tone="accent">
        Save
      </LegacyButton>
    );
  `,
  assert: assertions,
});

testCodemod(buttonProps, {
  name: "leaves a local Button component untouched",
  fileName: "src/Local.tsx",
  input: `
    const Button = (props) => <button {...props} />;
    export const Local = () => <Button color="primary" disabled />;
  `,
  unchanged: true,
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

testCodemod(stackLayout, {
  name: "migrates non-self-closing Stack elements without changing children",
  fileName: "src/Section.tsx",
  input: `
    import { Stack as Grid } from "@acme/ui-v1";
    export const Section = () => (
      <Grid spacing={1} direction="column">
        <h2>Title</h2>
        <p>Body</p>
      </Grid>
    );
  `,
  output: `
    import { Flex as Grid } from "@acme/ui-v2";

    export const Section = () => (
      <Grid axis="column" gap={1}>
        <h2>Title</h2>
        <p>Body</p>
      </Grid>
    );
  `,
  assert: assertions,
});

testCodemod(stackLayout, {
  name: "preserves extra Stack props and wraps the first meaningful panel child",
  fileName: "src/ComplexLayout.tsx",
  input: `
    import { Stack as Grid } from "@acme/ui-v1";
    export const Layout = () => (
      <>
        <Grid data-testid="layout" spacing={4} direction="column" align="center" />
        <LegacyPanel>
          <header>title</header>
          <main>content</main>
        </LegacyPanel>
      </>
    );
  `,
  output: `
    import { Flex as Grid } from "@acme/ui-v2";

    export const Layout = () => (
      <>
        <Grid data-testid="layout" align="center" axis="column" gap={4} />
        <LegacyPanel>
          <LayoutItem><header>title</header></LayoutItem>
          <main>content</main>
        </LegacyPanel>
      </>
    );
  `,
  assert: assertions,
});
