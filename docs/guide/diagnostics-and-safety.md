# Diagnostics and safety

Diagnostics describe why an automatic change was not applied and report problems found during execution.

```ts
interface Diagnostic {
  code: string;
  severity: "changed" | "skipped" | "review" | "failed";
  message: string;
  confidence: "safe" | "likely-safe" | "needs-review" | "unsafe";
  file?: string;
  range?: { start: number; end: number };
  hint?: string;
  related?: RelatedLocation[];
}
```

## Severity

| Severity  | Meaning                                                |
| --------- | ------------------------------------------------------ |
| `changed` | Informational record of a change                       |
| `skipped` | Expected condition prevented a change                  |
| `review`  | A person must decide how to handle the input           |
| `failed`  | Parse, assertion, engine, or project validation failed |

## Control an edit

```ts
.edit(({ config, skip, review, fail, diagnostic }) => {
  if (shouldIgnore(config)) {
    skip({
      code: "edit.ignored-config",
      message: "This configuration is explicitly excluded.",
    });
  }

  if (needsHumanDecision(config)) {
    review({
      code: "edit.dynamic-config",
      message: "The dynamic configuration cannot be changed automatically.",
    });
  }

  diagnostic({
    code: "edit.deprecated-value",
    severity: "review",
    message: "A deprecated value remains.",
    confidence: "needs-review",
  });
});
```

`skip`, `review`, and `fail` stop the current match and roll back its transaction. `diagnostic` lets the edit continue.

## Choose a result policy

Object paths and some list APIs return failures as values.

```ts
const result = object(config).take("server.port");

switch (result.kind) {
  case "value":
    object(config).set("port", result);
    break;
  case "missing":
    result.skip();
  default:
    result.review();
}
```

Use a convenience method when every failure has the same policy:

```ts
object(config).take("server.port").valueOrSkip();
object(config).take("server.port").valueOrReview();
object(config).take("server.port").valueOrFail();
```

Do not classify every unsupported shape as a failure. Use `skip` for an expected non-target, `review` for an input a person can resolve, and `fail` when the result cannot be trusted.

## Automatic safeguards

Comorph preserves the original source and emits a diagnostic for:

- Input or output parse failures
- Edits without a usable source span
- Comment-sensitive edits that could lose comments
- Overlapping patches
- Unexpected exceptions in setup or edit callbacks
- Idempotency assertion failures

Enable `parseOutput`, `idempotent`, and `noInternalError` in runner assertions to apply the same contract to codebase execution.
