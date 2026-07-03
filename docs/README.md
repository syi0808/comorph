# Comorph documentation

Comorph is a code-first codemod framework for JavaScript and TypeScript.

These Markdown files are the source for the user documentation. They separate task-oriented guides from API reference so they can later move into a documentation site without changing their structure.

## Start here

- [Introduction](./guide/index.md): the Comorph model and package layout
- [Getting started](./guide/getting-started.md): write, test, and dry-run your first codemod
- [Writing codemods](./guide/writing-codemods.md): the complete flow from file selection to editing

## Guides

- [Patterns and captures](./guide/patterns-and-captures.md)
- [Semantic matching](./guide/semantic-matching.md)
- [Editing code](./guide/editing-code.md)
- [Running codemods](./guide/running-codemods.md)
- [Testing codemods](./guide/testing-codemods.md)
- [Diagnostics and safety](./guide/diagnostics-and-safety.md)

## API reference

- [API overview](./api/index.md)
- [`codemod` and file selection](./api/codemod.md)
- [Patterns and builders](./api/patterns.md)
- [Query API](./api/query.md)
- [Domain editors](./api/editors.md)
- [Nodes and captures](./api/nodes-and-captures.md)
- [Engine API](./api/engine.md)
- [`@comorph/runner`](./api/runner.md)
- [`@comorph/test-utils`](./api/test-utils.md)

## Examples

The [`examples`](../examples/README.md) directory contains configuration, React design-system, and Node.js service migrations. Each example includes codemods, fixture tests, codebase execution, and project validation.

Files directly under `docs/` whose names begin with a date are design and implementation records. Use the guides and API reference above for the supported user-facing API.
