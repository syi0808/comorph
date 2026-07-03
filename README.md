<p align="center">
  <img src="./assets/logo.svg" alt="Comorph" width="240" />
</p>

# Comorph

Comorph is a code-first codemod framework for JavaScript and TypeScript. It finds code through structural patterns, checks semantic conditions, and expresses changes through typed node and domain APIs. It applies only the necessary patches to the original source.

## Why Comorph

Traditional AST-based codemods often require direct access to parser-specific node structures for both traversal and editing. The result is code that says more about the AST and printer than the intended migration. Even a small change can produce a formatting diff across an entire file.

Comorph is designed to keep the intent of a migration visible in the codemod itself:

```txt
Find code shapes with patterns.
Check semantic conditions with where.
Express changes through typed nodes and domain APIs.
```

## Philosophy

- **Separate structure from meaning.** `find` matches code shapes, while `where` checks semantic details such as import bindings and shadowing.
- **Express intent before implementation.** Domain APIs for objects, imports, JSX, and call arguments make raw AST manipulation an escape hatch instead of the default.
- **Respect the original source.** Comorph patches only the required ranges instead of printing the full AST, preserving the surrounding code and formatting.
- **Do not change code without enough confidence.** Ambiguous structures, comments that cannot be preserved safely, and conflicting patches produce diagnostics instead of forced edits.
- **Treat each match as a transaction.** If an edit cannot be completed, every change made for that match is rolled back.
- **Keep implementation boundaries replaceable.** The authoring API is separated from parser, matcher, and patch backends to avoid dependence on a specific AST implementation.

## Packages

Use [`comorph`](./packages/comorph) for the public codemod authoring API. [`@comorph/runner`](./packages/runner) and [`@comorph/test-utils`](./packages/test-utils) provide project execution and testing tools. The remaining `@comorph/*` packages expose the framework's individual layers.

## Documentation

Start with the [getting started guide](./docs/guide/getting-started.md), or browse the complete [guides and public API reference](./docs/README.md).

## License

Comorph is released under the [MIT License](./LICENSE).
