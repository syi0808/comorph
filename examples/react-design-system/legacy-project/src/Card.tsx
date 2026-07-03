import { Button, Stack } from "@acme/ui-v1";

export function Card() {
  return (
    <>
      <Stack direction="row" spacing={2} />
      <LegacyPanel>
        <Button color="primary" disabled />
      </LegacyPanel>
    </>
  );
}
