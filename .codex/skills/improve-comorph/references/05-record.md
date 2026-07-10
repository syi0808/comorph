# Step 5: Record

## Input

A validated implementation, its design brief, implementation summary, and validation report.

## Execute

Document current behavior rather than the conversation that produced it. Update only durable surfaces:

- `docs/guide/` for task-oriented workflows;
- `docs/api/` for supported contracts, options, diagnostics, and limits;
- examples for realistic end-to-end usage;
- facade or package README files for entry-point guidance;
- a dated `*-result.md` when work followed a substantial dated plan.

Keep dated plans and results as historical records, not the only documentation for supported public API. Describe stable concepts, conservative ambiguity behavior, supported scope, and explicit non-goals.

Avoid commit hashes, temporary file state, session reasoning, personal narration, and validation counts that will become misleading unless they belong in a historical result record.

For a result record, include implemented scope, safety policy, exact validation commands and outcomes, deviations from the plan, and remaining limits. Do not claim planned but unimplemented work.

Check code examples against current exports and types. Keep example API inventory current when public APIs change. Re-run relevant format, type, example, or documentation-adjacent checks.

## Handoff

Produce a final record summary containing:

- user-visible capability and intended workflow;
- updated guide, API, example, or result records;
- verified scope and exact remaining limits;
- any separately authorized release action still pending.

## Exit criteria

Documentation describes current behavior without relying on conversation context, historical implementation details are separated from supported API guidance, and remaining boundaries are explicit.
