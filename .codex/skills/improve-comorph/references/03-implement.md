# Step 3: Implement

## Input

An accepted implementation brief with representative cases and executable acceptance criteria.

## Execute

Inspect current code before editing and preserve unrelated worktree changes. If a material design choice remains unresolved, return to the design step.

Add the narrowest failing evidence first:

1. Colocated runtime regression in the owning package
2. Facade integration test when behavior crosses packages
3. Public type contract when supported API changes
4. Diagnostic and unchanged-output cases for unsafe input
5. Example or E2E case when a real migration is unblocked

Confirm failure for the intended reason. Then implement only the required vertical slice, generally in this dependency order:

1. Shared types and pattern contracts
2. Pattern builders or parser adapter accessors
3. Runtime captures, matcher, and domain semantics
4. Edit commands and final-state patch planning
5. Engine or runner orchestration
6. Public facade and export metadata
7. Type contracts, examples, and API inventory

Keep parser-specific nodes behind adapters. For interacting edits, merge semantic state before producing patches, eliminate redundant parent/child operations, and use the smallest owned range for comment sensitivity. Treat unexpected overlap after planning as a defect.

Preserve distinctions between local replacement and binding rename, and between import declaration changes and reference changes. Keep unsupported ambiguity safe through typed failure or diagnostics.

Run focused tests and typechecks while iterating. Update a realistic codemod when the change is user-facing and ensure it removes the motivating workaround. Do not commit, version, or publish unless explicitly requested.

## Handoff

Produce an implementation summary containing:

- contracts added and their initial failure reason;
- files and layers changed;
- semantic and compatibility decisions made;
- targeted checks run and results;
- deviations from the design;
- known unverified areas for validation.

## Exit criteria

The representative case works, unsafe variants follow the designed policy, targeted contracts pass, and any design deviation is explicit rather than hidden in code.
