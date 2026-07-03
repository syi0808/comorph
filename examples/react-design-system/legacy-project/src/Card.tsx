import { Button as LegacyButton, Stack as Grid } from "@acme/ui-v1";

export function Card() {
  return (
    <>
      <Grid aria-label="card actions" spacing={2} direction="row" align="center" />
      <LegacyPanel>
        <header>Actions</header>
        <LegacyButton size="small" disabled color="primary" />
      </LegacyPanel>
    </>
  );
}
