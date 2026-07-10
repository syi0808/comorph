# Step 4: Validate

## Input

An implementation summary, current diff, and the design acceptance criteria.

## Execute

Read the acceptance criteria, implementation summary, current diff, and relevant tests. Map each claim to a check before running broad commands.

Cover affected surfaces:

- owning-package runtime behavior;
- facade integration and unsafe-case diagnostics;
- public `comorph` types in `tests/types/public-api.test-d.ts`;
- runner types in `tests/runner-types/public-api.test-d.ts` when applicable;
- realistic examples, E2E behavior, and example API inventory;
- package build and distribution exports;
- formatting and lint for changed files.

Run checks in widening rings:

```sh
corepack pnpm --filter <package> test -- <test-file>
corepack pnpm typecheck
corepack pnpm test:types
corepack pnpm test
corepack pnpm test:examples
corepack pnpm check
corepack pnpm lint
corepack pnpm fmt:check
```

`corepack pnpm check` covers typecheck, public type tests, coverage, example API coverage, build, and distribution smoke testing. It does not replace lint and formatting checks.

Do not weaken a failing assertion, update a snapshot blindly, or narrow a gate to manufacture a pass. Classify failures as implementation defect, design defect, unrelated baseline failure, or environment limitation, then return to the appropriate stage when necessary.

## Handoff

Produce a validation report containing:

- acceptance criteria mapped to evidence;
- exact commands run and results;
- failures found and whether they require design or implementation re-entry;
- checks intentionally omitted with reasons;
- final status: validated or not validated.

## Exit criteria

Every acceptance criterion has evidence, the breadth of verification matches the affected surface, and no failure is concealed by narrowing or weakening a contract.
