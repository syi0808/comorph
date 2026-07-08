# API reference

The user-facing API is split across three packages.

## `comorph`

This package contains codemod authoring and in-memory execution APIs.

| Area       | Runtime exports                                                                               |
| ---------- | --------------------------------------------------------------------------------------------- |
| Definition | `codemod`                                                                                     |
| Patterns   | `call`, `expr`, `stmt`, `decl`, `objectExpr`, `arrayExpr`, `jsx`, `importDecl`, `exportDecl`  |
| Captures   | `capture`                                                                                     |
| Builders   | `identifier`, `literal`, `property`, `spread`, `objectValue`, `arrayValue`, `callValue`       |
| Domains    | `object`, `imports`, `jsxProps`, `jsxChildren`, `callArgs`, `arrayElements`, `func`, `policy` |
| Query      | `querySource`                                                                                 |
| Engine     | `createOxcParser`, `runTransform`                                                             |

Its type exports cover codemod contexts, queries, captures, nodes, diagnostics, parser adapters, and execution results.

### Type exports

| Area                   | Type exports                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Definition and query   | `CodemodContext`, `CodemodModule`, `EditContext`, `EditControlContext`, `FileEditApi`, `FileSelector`, `GlobInput`, `GuardResult`, `MatchedQuery`, `NodeCollection`, `NodeSelector`, `PickLocalNameOptions`, `QuerySourceOptions`, `ReadonlyMatchedQuery`, `ReadonlyQueryRoot`, `SourceQueryRoot`, `WhereContext`                                                                                                                                                                   |
| Domain editors         | `ArrayElementsEditor`, `CallArgsEditor`, `FindNamedImportOptions`, `FunctionBodyEditor`, `FunctionEditor`, `FunctionParamsEditor`, `ImportBindingHandle`, `ImportBindingResult`, `ImportManager`, `JsxChildrenEditor`, `JsxPropResult`, `JsxPropsEditor`, `JsxValue`, `ObjectEditor`, `ObjectEntriesResult`, `ObjectEntry`, `ObjectPolicyInput`, `ObjectRenameResult`, `PathTakeResult`, `ValueResult`                                                                              |
| Engine and adapters    | `BuilderAdapter`, `LanguageAdapter`, `MatcherAdapter`, `ParserAdapter`, `PatchAdapter`, `RunFileResult`, `RunTransformOptions`, `RunTransformResult`, `ScopeAdapter`                                                                                                                                                                                                                                                                                                                |
| Captures and symbols   | `ArgumentListCapture`, `BindingKind`, `BindingReference`, `BodyCapture`, `Capture`, `CaptureMap`, `DeclarationCapture`, `ExpressionCapture`, `ExportSpecifiersCapture`, `IdentifierCapture`, `ImportBinding`, `ImportBindingKind`, `ImportSpecifiersCapture`, `JsxPropsCapture`, `LiteralCapture`, `NodeCapture`, `NodeListCapture`, `ObjectLikeCapture`, `OptionalCapture`, `ParamListCapture`, `ReferenceCapture`, `ReferenceCaptureOptions`, `StatementCapture`, `SymbolContext` |
| Nodes                  | `AstNode`, `CallNode`, `ExportDeclarationNode`, `ExpressionNode`, `FunctionNode`, `IdentifierNode`, `ImportDeclarationNode`, `LiteralNode`, `MemberNode`, `VariableDeclarationNode`                                                                                                                                                                                                                                                                                                 |
| Patterns and values    | `DomainValue`, `LanguageId`, `ListEditResult`, `LiteralValue`, `NodeInput`, `NodeKind`, `Pattern`, `PatternCaptures`, `PatternKind`, `ReferenceKind`, `ReferencePositionHint`, `ReplaceImportInput`, `TemplateNode`                                                                                                                                                                                                                                                                 |
| Diagnostics and source | `Diagnostic`, `DiagnosticCode`, `DiagnosticInput`, `DiagnosticSeverity`, `PatchRange`, `Span`                                                                                                                                                                                                                                                                                                                                                                                       |

## `@comorph/runner`

| Runtime export  | Purpose                                 |
| --------------- | --------------------------------------- |
| `runCodebase`   | Transform a directory                   |
| `runProject`    | Transform and validate project commands |
| `watchCodebase` | Watch and rerun a codebase              |
| `watchProject`  | Watch and rerun project validation      |
| `minimizeRepro` | Reduce a failing input                  |
| `saveRepro`     | Save a Vitest repro                     |

See the [`@comorph/runner` reference](./runner.md) for options and result types.

## `@comorph/test-utils`

| Runtime export | Purpose                                 |
| -------------- | --------------------------------------- |
| `testCodemod`  | Register a Vitest fixture test          |
| `runFixture`   | Run a fixture and return the raw result |

See the [`@comorph/test-utils` reference](./test-utils.md).

## Lower-level packages

Packages such as `@comorph/core`, `@comorph/pattern`, `@comorph/domain-js`, and `@comorph/engine` also expose their individual layers. Use `comorph` as the stable entry point for normal codemods. Import a lower-level package directly only when replacing a parser, matcher, or patch backend.
