# Step 1: Audit

## Input

A request, symptom, migration example, regression, or capability idea.

## Execute

Run from the repository root. Preserve unrelated worktree changes. Inspect Git state, relevant source, colocated tests, public type tests, guides, API reference, examples, and the newest relevant implementation record.

Resolve conflicting sources in this order:

1. Current implementation and tests
2. Current guides and API reference
3. Newest relevant implementation result
4. Dated plans and specifications
5. `architecture.md` as long-term intent

Use `rg` and `rg --files` to trace symbols and affected surfaces. Do not infer current capability from an old plan alone.

Reduce the request to concrete source-to-output behavior, a diagnostic mismatch, a type contract, or a runner outcome. Reproduce it with the smallest existing test surface when practical.

Determine:

- whether existing primitives already solve the request through composition;
- whether the issue belongs to authoring API, pattern/capture, domain semantics, edit commands, patch planning, parser adaptation, execution, or tooling;
- whether the root problem is semantic or facade ergonomics;
- which ambiguous cases must remain unchanged or diagnostic-only;
- whether a real migration is blocked or the idea only broadens API surface.

Do not implement during this step unless implementation is explicitly requested and the workflow continues through later stages.

## Handoff

Produce a compact audit brief containing:

- representative input and desired output or observed and expected behavior;
- current behavior and evidence;
- likely root boundary and affected packages;
- existing workaround or composition option;
- safety risks and unknowns;
- recommendation: stop, diagnose further, design a change, or use an existing API.

## Exit criteria

The problem is reproducible or evidence-backed, context-independent, and specific enough to design without rediscovering the repository.
