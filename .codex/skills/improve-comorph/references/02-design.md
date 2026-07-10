# Step 2: Design

## Input

An audit brief that identifies a concrete blocker and its likely owning layers.

## Execute

Select the smallest semantic capability that solves the representative case. Prefer composing existing primitives. Add public API only when composition is unsafe, repeatedly awkward, or unable to express the required semantics.

Preserve these constraints:

- Keep raw parser AST out of public APIs.
- Keep AST access read-only and route edits through commands and source patches.
- Preserve the `find -> where -> edit` authoring model.
- Compute final semantic state before patch emission when edits interact.
- Treat ambiguous bindings, computed keys, spreads, spans, comments, or overlaps conservatively.
- Distinguish capture-local, binding-wide, declaration, and reference edits.
- Maintain compatibility unless a breaking change is explicitly intended.

State why the capability belongs in Comorph core rather than migration-specific code. Identify only affected layers: shared types, AST adapter, core query, pattern authoring, edit commands, JS domains, matcher/engine, patch planner, runner/test utilities, facade, examples, or docs.

Define failing contracts before implementation:

- owning-package runtime behavior;
- unsafe-case diagnostics and unchanged output;
- public type inference when the surface changes;
- realistic example or E2E behavior when a migration is unblocked;
- package export or distribution behavior when applicable.

Order implementation in dependency direction. Add a dated design record only for a substantial or durable cross-package decision.

## Handoff

Produce an implementation brief containing:

- problem statement and goal;
- included and excluded scope;
- semantic rules and ambiguity policy;
- affected vertical slice;
- public API delta, if any;
- failing contract cases;
- ordered implementation phases;
- acceptance criteria and validation gates.

## Exit criteria

The design has no unresolved choice that would materially change implementation, and each acceptance criterion is observable through a test, diagnostic, example, or build check.
