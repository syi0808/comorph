# comorph 최종 설계서

## 0. 프로젝트 정의

`comorph`는 **code-first codemod framework**다.

목표는 다음과 같다.

```txt
ast-grep처럼 구조적으로 찾고,
jscodeshift처럼 코드로 변환하되,
AST를 직접 조작하지 않고 typed domain object를 통해 안전하게 수정한다.
```

대표 DX:

```ts
import {
  codemod,
  call,
  capture,
  object,
} from "comorph";

export default codemod("config-hello-world", ({ files }) => {
  files.ts()
    .find(call`defineConfig(${capture.objectLike("config")})`)
    .where(({ defineConfig }) => {
      return defineConfig.importedFrom("vite");
    })
    .edit(({ config }) => {
      const cfg = object(config);

      const world = cfg.take("hello.world").valueOrSkip();
      cfg.set("helloWorld", world);
    });
});
```

---

## 1. 핵심 설계 결정

```txt
1. 처음부터 monorepo로 구성한다.
2. public API는 comorph 패키지 하나로 노출한다.
3. 내부 패키지는 parser / pattern / edit / domain / engine / patch로 분리한다.
4. AST 기준은 ESTree-like로 잡되, raw ESTree를 public API로 노출하지 않는다.
5. parser backend는 AstAdapter로 추상화한다.
6. 기본 parser backend는 OXC를 가정한다.
7. Babel/SWC parser backend는 adapter로 추가 가능하게 둔다.
8. Range 대신 Span + SourceIndex + PatchRange를 사용한다.
9. AST는 read-only로 다루고, 수정은 command buffer + source patch로 처리한다.
10. edit block 하나가 implicit transaction boundary다.
11. capture name은 pattern tree 전체에서 전역 유일해야 한다.
12. capture name 중복은 어떤 경우에도 허용하지 않는다.
13. capture는 equality constraint가 아니다.
14. moveTo는 core primitive가 아니다.
15. object path migration은 take / set / remove / get 조합으로 처리한다.
16. 단순 실패 처리는 valueOrSkip()으로 처리한다.
17. 복잡한 실패 처리는 typed result + switch/if로 처리한다.
18. 자동 수정은 보수적으로, diagnostic은 넓게 제공한다.
```

---

## 2. Monorepo 구조

```txt
comorph/
  package.json
  pnpm-workspace.yaml
  tsconfig.base.json

  packages/
    comorph/
      src/index.ts

    types/
      src/index.ts
      src/source.ts
      src/span.ts
      src/diagnostic.ts
      src/capture.ts
      src/pattern.ts

    ast/
      src/index.ts
      src/adapter.ts
      src/node.ts
      src/source-index.ts

    core/
      src/index.ts
      src/codemod.ts
      src/files.ts
      src/query.ts
      src/registry.ts

    pattern/
      src/index.ts
      src/capture.ts
      src/tags.ts
      src/duplicate.ts
      src/compile.ts

    edit/
      src/index.ts
      src/session.ts
      src/command.ts
      src/signal.ts

    domain-object/
      src/index.ts
      src/editor.ts
      src/path.ts
      src/result.ts
      src/policy.ts
      src/resolver.ts

    domain-jsx/
      src/index.ts
      src/editor.ts
      src/result.ts

    domain-imports/
      src/index.ts
      src/manager.ts
      src/result.ts

    domain-expr/
      src/index.ts
      src/builder.ts

    engine/
      src/index.ts
      src/runner.ts
      src/matcher.ts
      src/scope.ts
      src/symbol.ts
      src/runtime-context.ts

    parser-oxc/
      src/index.ts
      src/parser.ts
      src/adapter.ts

    parser-babel/
      src/index.ts
      src/parser.ts
      src/adapter.ts

    parser-swc/
      src/index.ts
      src/parser.ts
      src/adapter.ts

    patch/
      src/index.ts
      src/patch.ts
      src/planner.ts
      src/apply.ts

    cli/
      src/index.ts
      src/run.ts
      src/load-transform.ts

    test-utils/
      src/index.ts
      src/fixture.ts
      src/run-fixture.ts
```

---

## 3. 패키지 책임

### `comorph`

사용자가 import하는 public facade package.

```ts
export {
  codemod,
  call,
  expr,
  stmt,
  jsx,
  objectExpr,
  importDecl,
  capture,
  object,
  jsxProps,
  imports,
  exprValue,
  objectValue,
  arrayValue,
  policy,
};
```

---

### `@comorph/types`

공통 타입만 제공한다.

```txt
- SourceFile
- Span
- PatchRange
- Diagnostic
- Capture value types
- Pattern type
```

다른 comorph 패키지에 의존하지 않는다.

---

### `@comorph/ast`

parser backend를 숨기는 AST facade.

```txt
- AstAdapter
- NodeHandle
- SourceIndex
- span -> patch range 변환
```

---

### `@comorph/core`

codemod authoring API의 뼈대.

```txt
- codemod()
- files.ts()
- find()
- where()
- edit()
- TransformRegistry
```

실제 실행은 하지 않는다.

---

### `@comorph/pattern`

구조적 pattern과 capture 담당.

```txt
- capture()
- call``
- expr``
- jsx``
- objectExpr``
- importDecl``
- duplicate capture name 검증
```

---

### `@comorph/edit`

transaction과 command buffer 담당.

```txt
- EditSession
- EditCommand
- SkipEditSignal
- ReviewEditSignal
- FailEditSignal
```

---

### `@comorph/domain-object`

object migration 도메인 API.

```txt
- object()
- cfg.get()
- cfg.take()
- cfg.set()
- cfg.remove()
- valueOrSkip()
```

---

### `@comorph/domain-jsx`

JSX props migration 도메인 API.

```txt
- jsxProps()
- props.get()
- props.take()
- props.set()
- props.remove()
```

---

### `@comorph/domain-imports`

import migration 도메인 API.

```txt
- imports()
- addDefault()
- addNamed()
- removeNamed()
```

---

### `@comorph/engine`

실제 실행 조립.

```txt
- parser 실행
- pattern matcher 실행
- where predicate 실행
- edit session 실행
- patch planner 실행
```

---

### `@comorph/parser-oxc`

기본 parser backend.

```txt
- OXC parse
- OXC AST adapter
- Span 추출
```

---

### `@comorph/patch`

command를 source patch로 변환.

```txt
- object property remove/set
- jsx prop remove/set
- import add/remove
- applyPatches()
```

---

## 4. 의존성 방향

```txt
types
  <- ast
  <- pattern
  <- edit
  <- core
  <- domain-object
  <- domain-jsx
  <- domain-imports
  <- domain-expr
  <- engine
  <- parser-oxc
  <- parser-babel
  <- parser-swc
  <- patch
  <- cli
  <- comorph
```

중요한 규칙:

```txt
1. @comorph/types는 어떤 comorph 패키지에도 의존하지 않는다.
2. @comorph/pattern은 @comorph/core에 의존하지 않는다.
3. @comorph/domain-*은 @comorph/core에 의존하지 않는다.
4. @comorph/core는 @comorph/domain-*을 모른다.
5. @comorph/engine이 core, pattern, edit, patch, parser를 조립한다.
6. comorph 패키지는 public facade다.
```

---

## 5. AST 설계

### 5.1 Raw AST를 직접 기준으로 삼지 않는다

parser backend는 OXC, Babel, SWC 등으로 교체될 수 있다.

따라서 comorph 내부 domain layer는 raw AST shape를 직접 보지 않는다.

```txt
Raw Parser AST
  -> AstAdapter
  -> NodeHandle / Capture
  -> Domain Editor
  -> EditCommand
  -> SourcePatch
```

---

### 5.2 ESTree-like 기준

외부 사고 모델은 ESTree/TS-ESTree 계열에 가깝게 잡는다.

하지만 public API에서 ESTree node를 직접 다루게 하지 않는다.

권장 escape hatch:

```ts
const raw = config.raw();
```

기본 사용자는 raw AST를 만지지 않는다.

```ts
const cfg = object(config);
const value = cfg.take("hello.world").valueOrSkip();
cfg.set("helloWorld", value);
```

---

## 6. Span / SourceIndex / PatchRange

### 6.1 Range 대신 Span을 사용한다

parser마다 offset 단위가 다를 수 있다.

```ts
export type OffsetUnit =
  | "utf8-byte"
  | "utf16-code-unit";

export interface Span {
  start: number;
  end: number;
  unit: OffsetUnit;
}
```

---

### 6.2 Patch에는 Span을 직접 쓰지 않는다

source patch는 JS string에 적용되어야 한다.

```ts
export interface PatchRange {
  start: number;
  end: number;
}
```

`Span`은 반드시 `SourceIndex`를 통해 `PatchRange`로 변환한다.

```ts
export interface SourceIndex {
  toPatchRange(span: Span): PatchRange;

  lineStart(offset: number): number;
  lineEnd(offset: number): number;

  text(range: PatchRange): string;
}
```

---

### 6.3 SourceIndex 구현 원칙

```txt
1. 파일마다 SourceIndex를 한 번 만든다.
2. ASCII-only 파일은 fast path로 처리한다.
3. non-ASCII 파일만 utf8 byte offset <-> utf16 code unit offset table을 만든다.
4. source scanning으로 node 위치를 추측하지 않는다.
```

---

## 7. `@comorph/types`

### `source.ts`

```ts
export interface SourceFile<RawNode = unknown> {
  path: string;
  source: string;
  ast: RawNode;
}
```

---

### `span.ts`

```ts
export type OffsetUnit =
  | "utf8-byte"
  | "utf16-code-unit";

export interface Span {
  start: number;
  end: number;
  unit: OffsetUnit;
}

export interface PatchRange {
  start: number;
  end: number;
}
```

---

### `diagnostic.ts`

```ts
export type DiagnosticSeverity =
  | "changed"
  | "skipped"
  | "review"
  | "failed";

export type DiagnosticConfidence =
  | "safe"
  | "likely-safe"
  | "needs-review"
  | "unsafe";

export type DiagnosticCode =
  | "capture.duplicate-name"

  | "path.missing"
  | "path.from-spread"
  | "path.overridden-by-spread"
  | "path.dynamic"
  | "path.ambiguous"
  | "path.unsupported"
  | "path.target-exists"

  | "object.not-object-like"
  | "object.multiple-consumers"
  | "object.imported-object"
  | "object.function-return"
  | "object.conditional"

  | "jsx.props.missing"
  | "jsx.props.from-spread"
  | "jsx.props.spread-after-explicit"
  | "jsx.props.target-exists"

  | "import.target-exists"
  | "import.name-conflict"
  | "import.unsupported"

  | "patch.missing-span"
  | "patch.comment-sensitive"
  | "engine.internal-error";

export interface Diagnostic {
  code: DiagnosticCode;
  severity: DiagnosticSeverity;

  file?: string;
  range?: PatchRange;

  message: string;
  hint?: string;

  related?: RelatedLocation[];

  confidence: DiagnosticConfidence;
}

export interface RelatedLocation {
  file: string;
  range?: PatchRange;
  message: string;
}
```

---

### `capture.ts`

```ts
import type { SourceFile } from "./source";
import type { Span } from "./span";

export type CaptureMap = Record<string, unknown>;

export interface NodeCapture<RawNode = unknown> {
  node: RawNode;
  file: SourceFile<RawNode>;

  raw(): RawNode;
  span(): Span | undefined;
  replaceWith(value: unknown): void;
}

export interface ExpressionCapture<RawNode = unknown>
  extends NodeCapture<RawNode> {
  expression(): RawNode;
  structurallyEquals(other: ExpressionCapture<RawNode>): boolean;
}

export interface ObjectLikeCapture<RawNode = unknown>
  extends ExpressionCapture<RawNode> {
  readonly objectLikeBrand: unique symbol;
}

export interface JsxPropsCapture<RawNode = unknown>
  extends NodeCapture<RawNode> {
  readonly jsxPropsBrand: unique symbol;
}

export interface JsxChildrenCapture<RawNode = unknown>
  extends NodeCapture<RawNode> {
  readonly jsxChildrenBrand: unique symbol;
}

export interface ImportSpecifiersCapture<RawNode = unknown>
  extends NodeCapture<RawNode> {
  named(): ImportSpecifierCapture<RawNode>[];
}

export interface ImportSpecifierCapture<RawNode = unknown>
  extends NodeCapture<RawNode> {
  importedName(): string;
  localName(): string;
  remove(): void;
}

export interface ImportSourceCapture<RawNode = unknown>
  extends NodeCapture<RawNode> {
  value(): string;
}

export interface OptionalCapture<T> {
  value: T | undefined;
}
```

---

### `pattern.ts`

```ts
import type { CaptureMap } from "./capture";

export interface Pattern<Captures extends CaptureMap> {
  readonly kind: "pattern";
  readonly patternKind: PatternKind;
  readonly source: string;
  readonly captures: Captures;
  readonly captureNames: readonly string[];
  readonly compiled?: unknown;
}

export type PatternKind =
  | "call"
  | "expr"
  | "stmt"
  | "jsx"
  | "objectExpr"
  | "importDecl";

export interface PatternPart {
  readonly kind: string;
}

export interface Capture<
  Name extends string,
  Value,
  InnerCaptures extends CaptureMap = {},
> extends PatternPart {
  readonly kind: "capture";
  readonly name: Name;
  readonly valueType?: Value;
  readonly innerCaptures?: InnerCaptures;
}

export type PatternCaptures<P> =
  P extends Pattern<infer C>
    ? C
    : never;
```

---

## 8. `@comorph/ast`

### `AstAdapter`

```ts
import type {
  SourceFile,
  Span,
} from "@comorph/types";

export interface AstAdapter<RawNode = unknown> {
  name: string;

  kind(node: RawNode): string;
  span(node: RawNode): Span | undefined;

  children(node: RawNode): Iterable<RawNode>;

  isProgram(node: RawNode): boolean;

  isIdentifier(node: RawNode): boolean;
  identifierName(node: RawNode): string | undefined;

  isLiteral(node: RawNode): boolean;
  literalValue(
    node: RawNode,
  ): string | number | boolean | null | undefined;

  isStringLiteral(node: RawNode): boolean;
  stringLiteralValue(node: RawNode): string | undefined;

  isObjectExpression(node: RawNode): boolean;
  objectMembers(node: RawNode): readonly ObjectMember<RawNode>[];

  isProperty(node: RawNode): boolean;
  propertyKey(node: RawNode): RawNode | undefined;
  propertyValue(node: RawNode): RawNode | undefined;
  propertyComputed(node: RawNode): boolean;
  propertyShorthand(node: RawNode): boolean;

  isSpreadElement(node: RawNode): boolean;
  spreadArgument(node: RawNode): RawNode | undefined;

  isCallExpression(node: RawNode): boolean;
  callCallee(node: RawNode): RawNode | undefined;
  callArguments(node: RawNode): readonly RawNode[];

  isMemberExpression(node: RawNode): boolean;
  memberObject(node: RawNode): RawNode | undefined;
  memberProperty(node: RawNode): RawNode | undefined;
  memberComputed(node: RawNode): boolean;

  isImportDeclaration(node: RawNode): boolean;
  importSource(node: RawNode): string | undefined;
  importSpecifiers(node: RawNode): readonly RawNode[];

  isJsxElement(node: RawNode): boolean;
  jsxOpeningElement(node: RawNode): RawNode | undefined;
  jsxElementName(node: RawNode): string | undefined;

  comments?(file: SourceFile<RawNode>): readonly Comment[];
  tokens?(file: SourceFile<RawNode>): readonly Token[];
}
```

---

### `ObjectMember`

```ts
export type ObjectMember<RawNode> =
  | {
      kind: "property";
      node: RawNode;
      key: RawNode;
      value: RawNode;
      computed: boolean;
      shorthand: boolean;
    }
  | {
      kind: "spread";
      node: RawNode;
      argument: RawNode;
    };
```

---

### `NodeHandle`

```ts
import type {
  SourceFile,
  Span,
} from "@comorph/types";
import type { AstAdapter } from "./adapter";

export interface NodeHandle<RawNode = unknown> {
  readonly file: SourceFile<RawNode>;
  readonly node: RawNode;
  readonly adapter: AstAdapter<RawNode>;

  kind(): string;
  span(): Span | undefined;
  raw(): RawNode;
}
```

---

### `SourceIndex`

```ts
import type {
  Span,
  PatchRange,
} from "@comorph/types";

export interface SourceIndex {
  toPatchRange(span: Span): PatchRange;

  lineStart(offset: number): number;
  lineEnd(offset: number): number;

  text(range: PatchRange): string;
}

export function createSourceIndex(source: string): SourceIndex {
  const asciiOnly = isAsciiOnly(source);

  if (asciiOnly) {
    return createAsciiSourceIndex(source);
  }

  return createUtf8Utf16SourceIndex(source);
}

function isAsciiOnly(source: string): boolean {
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) > 0x7f) {
      return false;
    }
  }

  return true;
}
```

---

## 9. Parser Adapter

### `ParserAdapter`

```ts
import type {
  SourceFile,
  Diagnostic,
} from "@comorph/types";
import type { AstAdapter } from "@comorph/ast";

export interface ParserAdapter<RawNode = unknown> {
  name: string;

  parse(input: ParseInput): ParseResult<RawNode>;

  ast: AstAdapter<RawNode>;
}

export interface ParseInput {
  path: string;
  source: string;
  syntax: "js" | "jsx" | "ts" | "tsx";
}

export interface ParseResult<RawNode> {
  file: SourceFile<RawNode>;
  diagnostics: Diagnostic[];
  moduleInfo?: ModuleInfo;
}

export interface ModuleInfo {
  imports: unknown[];
  exports: unknown[];
}
```

---

## 10. `@comorph/parser-oxc`

OXC는 기본 parser backend다.

### 설계 원칙

```txt
1. OXC raw AST를 그대로 유지한다.
2. OXC AST shape는 parser-oxc adapter 내부에만 가둔다.
3. OXC start/end/range/span 차이는 adapter.span()에서 흡수한다.
4. span unit은 반드시 명시한다.
5. span이 없는 node는 patch 대상이 될 수 없다.
```

### Parser skeleton

```ts
import type {
  ParserAdapter,
  ParseInput,
  ParseResult,
} from "@comorph/engine";
import { oxcAstAdapter } from "./adapter";

export function createOxcParser(): ParserAdapter<OxcNode> {
  return {
    name: "oxc",

    parse(input: ParseInput): ParseResult<OxcNode> {
      // 실제 구현에서는 oxc-parser 사용.
      const result = parseWithOxc(input);

      return {
        file: {
          path: input.path,
          source: input.source,
          ast: result.program,
        },
        diagnostics: result.errors.map(toDiagnostic),
        moduleInfo: result.moduleInfo,
      };
    },

    ast: oxcAstAdapter,
  };
}
```

---

### OXC span adapter

```ts
import type {
  Span,
} from "@comorph/types";
import type {
  AstAdapter,
  ObjectMember,
} from "@comorph/ast";

export const oxcAstAdapter: AstAdapter<OxcNode> = {
  name: "oxc",

  kind(node) {
    return node.type;
  },

  span(node): Span | undefined {
    if (
      typeof node.start === "number" &&
      typeof node.end === "number"
    ) {
      return {
        start: node.start,
        end: node.end,
        unit: "utf16-code-unit",
      };
    }

    if (Array.isArray(node.range)) {
      return {
        start: node.range[0],
        end: node.range[1],
        unit: "utf16-code-unit",
      };
    }

    if (node.span) {
      return {
        start: node.span.start,
        end: node.span.end,
        unit: "utf8-byte",
      };
    }

    return undefined;
  },

  children(node) {
    return getChildrenFromEstreeLikeNode(node);
  },

  isProgram(node) {
    return node.type === "Program";
  },

  isIdentifier(node) {
    return node.type === "Identifier";
  },

  identifierName(node) {
    return node.type === "Identifier" ? node.name : undefined;
  },

  isLiteral(node) {
    return node.type === "Literal";
  },

  literalValue(node) {
    return node.type === "Literal" ? node.value : undefined;
  },

  isStringLiteral(node) {
    return node.type === "Literal" && typeof node.value === "string";
  },

  stringLiteralValue(node) {
    return node.type === "Literal" && typeof node.value === "string"
      ? node.value
      : undefined;
  },

  isObjectExpression(node) {
    return node.type === "ObjectExpression";
  },

  objectMembers(node): readonly ObjectMember<OxcNode>[] {
    if (node.type !== "ObjectExpression") {
      return [];
    }

    return node.properties.map((property) => {
      if (property.type === "SpreadElement") {
        return {
          kind: "spread",
          node: property,
          argument: property.argument,
        };
      }

      return {
        kind: "property",
        node: property,
        key: property.key,
        value: property.value,
        computed: property.computed === true,
        shorthand: property.shorthand === true,
      };
    });
  },

  isProperty(node) {
    return node.type === "Property";
  },

  propertyKey(node) {
    return node.type === "Property" ? node.key : undefined;
  },

  propertyValue(node) {
    return node.type === "Property" ? node.value : undefined;
  },

  propertyComputed(node) {
    return node.type === "Property" && node.computed === true;
  },

  propertyShorthand(node) {
    return node.type === "Property" && node.shorthand === true;
  },

  isSpreadElement(node) {
    return node.type === "SpreadElement";
  },

  spreadArgument(node) {
    return node.type === "SpreadElement" ? node.argument : undefined;
  },

  isCallExpression(node) {
    return node.type === "CallExpression";
  },

  callCallee(node) {
    return node.type === "CallExpression" ? node.callee : undefined;
  },

  callArguments(node) {
    return node.type === "CallExpression" ? node.arguments : [];
  },

  isMemberExpression(node) {
    return node.type === "MemberExpression";
  },

  memberObject(node) {
    return node.type === "MemberExpression" ? node.object : undefined;
  },

  memberProperty(node) {
    return node.type === "MemberExpression" ? node.property : undefined;
  },

  memberComputed(node) {
    return node.type === "MemberExpression" && node.computed === true;
  },

  isImportDeclaration(node) {
    return node.type === "ImportDeclaration";
  },

  importSource(node) {
    return node.type === "ImportDeclaration" && node.source?.value
      ? String(node.source.value)
      : undefined;
  },

  importSpecifiers(node) {
    return node.type === "ImportDeclaration"
      ? node.specifiers ?? []
      : [];
  },

  isJsxElement(node) {
    return node.type === "JSXElement";
  },

  jsxOpeningElement(node) {
    return node.type === "JSXElement"
      ? node.openingElement
      : undefined;
  },

  jsxElementName(node) {
    if (node.type !== "JSXElement") {
      return undefined;
    }

    const name = node.openingElement?.name;

    if (name?.type === "JSXIdentifier") {
      return name.name;
    }

    return undefined;
  },
};
```

---

## 11. `@comorph/pattern`

### Capture name 정책

capture name은 pattern tree 전체에서 전역 유일해야 한다.

금지:

```ts
expr`${capture("x")} + ${capture("x")}`
```

금지:

```ts
const x = capture("x");
expr`${x} + ${x}`;
```

금지:

```ts
capture.node(
  "config",
  objectExpr`{
    config: ${capture.objectLike("config")}
  }`,
);
```

동일성 비교는 capture 중복으로 표현하지 않는다.

```ts
files.ts()
  .find(expr`${capture("left")} + ${capture("right")}`)
  .where(({ left, right }) => {
    return left.structurallyEquals(right);
  })
  .edit(({ left }) => {
    left.replaceWith(exprValue`${left} * 2`);
  });
```

---

### `capture.ts`

```ts
import type {
  Capture,
  Pattern,
  ExpressionCapture,
  NodeCapture,
  ObjectLikeCapture,
  JsxPropsCapture,
  JsxChildrenCapture,
  ImportSpecifiersCapture,
  ImportSourceCapture,
  OptionalCapture,
} from "@comorph/types";

function createCapture<Name extends string, Value>(
  name: Name,
): Capture<Name, Value> {
  return {
    kind: "capture",
    name,
  } as Capture<Name, Value>;
}

export const capture = Object.assign(
  function capture<Name extends string>(
    name: Name,
  ): Capture<Name, ExpressionCapture> {
    return createCapture<Name, ExpressionCapture>(name);
  },
  {
    expression<Name extends string>(
      name: Name,
    ): Capture<Name, ExpressionCapture> {
      return createCapture<Name, ExpressionCapture>(name);
    },

    node<Name extends string, P extends Pattern<any>>(
      name: Name,
      pattern: P,
    ): Capture<Name, NodeCapture, P["captures"]> {
      return {
        kind: "capture",
        name,
        innerCaptures: pattern.captures,
      } as Capture<Name, NodeCapture, P["captures"]>;
    },

    objectLike<Name extends string>(
      name: Name,
    ): Capture<Name, ObjectLikeCapture> {
      return createCapture<Name, ObjectLikeCapture>(name);
    },

    props<Name extends string>(
      name: Name,
    ): Capture<Name, JsxPropsCapture> {
      return createCapture<Name, JsxPropsCapture>(name);
    },

    children<Name extends string>(
      name: Name,
    ): Capture<Name, JsxChildrenCapture> {
      return createCapture<Name, JsxChildrenCapture>(name);
    },

    imports<Name extends string>(
      name: Name,
    ): Capture<Name, ImportSpecifiersCapture> {
      return createCapture<Name, ImportSpecifiersCapture>(name);
    },

    source<Name extends string>(
      name: Name,
    ): Capture<Name, ImportSourceCapture> {
      return createCapture<Name, ImportSourceCapture>(name);
    },

    optional<Name extends string>(
      name: Name,
    ): Capture<Name, OptionalCapture<ExpressionCapture>> {
      return createCapture<Name, OptionalCapture<ExpressionCapture>>(name);
    },
  },
);
```

---

### `tags.ts`

```ts
import type {
  Capture,
  CaptureMap,
  Pattern,
  PatternKind,
  PatternPart,
} from "@comorph/types";
import { assertUniqueCaptureNames } from "./duplicate";

type UnionToIntersection<U> =
  (U extends any ? (arg: U) => void : never) extends
    (arg: infer I) => void
      ? I
      : never;

type CapturesOfPart<Part> =
  Part extends Capture<infer Name, infer Value, infer Inner>
    ? { [K in Name]: Value } & Inner
    : {};

type InferCaptures<Parts extends readonly unknown[]> =
  UnionToIntersection<CapturesOfPart<Parts[number]>>;

function createPattern<Parts extends readonly PatternPart[]>(
  patternKind: PatternKind,
  strings: TemplateStringsArray,
  parts: Parts,
): Pattern<InferCaptures<Parts>> {
  const captureNames = collectCaptureNames(parts);

  assertUniqueCaptureNames(captureNames);

  return {
    kind: "pattern",
    patternKind,
    source: composePatternSource(strings, parts),
    captures: {} as InferCaptures<Parts>,
    captureNames,
  };
}

function collectCaptureNames(parts: readonly PatternPart[]): string[] {
  const names: string[] = [];

  for (const part of parts) {
    if (part.kind !== "capture") continue;

    const capture = part as Capture<string, unknown, CaptureMap>;

    names.push(capture.name);

    if (capture.innerCaptures) {
      names.push(...Object.keys(capture.innerCaptures));
    }
  }

  return names;
}

function composePatternSource(
  strings: TemplateStringsArray,
  parts: readonly PatternPart[],
): string {
  let source = "";

  for (let i = 0; i < strings.length; i++) {
    source += strings[i];

    if (i < parts.length) {
      source += `__COMORPH_CAPTURE_${i}__`;
    }
  }

  return source;
}

export function call<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>> {
  return createPattern("call", strings, parts);
}

export function expr<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>> {
  return createPattern("expr", strings, parts);
}

export function stmt<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>> {
  return createPattern("stmt", strings, parts);
}

export function jsx<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>> {
  return createPattern("jsx", strings, parts);
}

export function objectExpr<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>> {
  return createPattern("objectExpr", strings, parts);
}

export function importDecl<Parts extends readonly PatternPart[]>(
  strings: TemplateStringsArray,
  ...parts: Parts
): Pattern<InferCaptures<Parts>> {
  return createPattern("importDecl", strings, parts);
}
```

---

## 12. `@comorph/core`

### `codemod.ts`

```ts
import {
  createFileSelector,
  type FileSelector,
} from "./files";
import { TransformRegistry } from "./registry";
import type { Diagnostic } from "@comorph/types";

export interface CodemodContext {
  files: FileSelector;
  report: ReportApi;
}

export interface ReportApi {
  diagnostic(diagnostic: Diagnostic): void;
}

export interface CodemodModule {
  name: string;
  setup(ctx: CodemodContext): void;
}

export function codemod(
  name: string,
  setup: (ctx: CodemodContext) => void,
): CodemodModule {
  return {
    name,
    setup,
  };
}

export function createCodemodContext(
  registry: TransformRegistry,
): CodemodContext {
  return {
    files: createFileSelector(registry),
    report: {
      diagnostic(diagnostic) {
        registry.addDiagnostic(diagnostic);
      },
    },
  };
}
```

---

### `query.ts`

```ts
import type {
  CaptureMap,
  Pattern,
  PatternCaptures,
  DiagnosticInput,
} from "@comorph/types";
import type { TransformRegistry } from "./registry";

export interface SourceQueryRoot {
  use(policy: unknown): SourceQueryRoot;

  find<P extends Pattern<any>>(
    pattern: P,
  ): MatchedQuery<PatternCaptures<P>>;
}

export type WhereContext<Captures extends CaptureMap> =
  Captures & SemanticContext;

export type EditContext<Captures extends CaptureMap> =
  Captures & EditControlContext;

export interface SemanticContext {
  [symbolName: string]: unknown;
}

export interface EditControlContext {
  skip(reason: DiagnosticInput | unknown): never;
  review(reason: DiagnosticInput | unknown): never;
  fail(reason: DiagnosticInput | Error | unknown): never;
  diagnostic(input: DiagnosticInput): void;
}

export interface MatchedQuery<Captures extends CaptureMap> {
  where(
    predicate: (ctx: WhereContext<Captures>) => boolean,
  ): MatchedQuery<Captures>;

  edit(
    transform: (ctx: EditContext<Captures>) => void,
  ): void;
}
```

---

## 13. `@comorph/edit`

### `command.ts`

```ts
import type { PatchRange } from "@comorph/types";

export type EditCommand =
  | RemoveObjectPropertyCommand
  | SetObjectPropertyCommand
  | RemoveNodeCommand
  | ReplaceNodeCommand
  | AddImportCommand
  | RemoveImportSpecifierCommand
  | SetJsxPropCommand
  | RemoveJsxPropCommand;

export interface RemoveObjectPropertyCommand {
  kind: "object.remove-property";
  path: string;
  target: unknown;
  node?: unknown;
}

export interface SetObjectPropertyCommand {
  kind: "object.set-property";
  path: string;
  value: unknown;
  target: unknown;
}

export interface RemoveNodeCommand {
  kind: "node.remove";
  target: unknown;
  range?: PatchRange;
}

export interface ReplaceNodeCommand {
  kind: "node.replace";
  target: unknown;
  value: unknown;
  range?: PatchRange;
}

export interface AddImportCommand {
  kind: "import.add";
  source: string;
  importedKind: "default" | "named" | "namespace";
  imported?: string;
  local: string;
}

export interface RemoveImportSpecifierCommand {
  kind: "import.remove-specifier";
  target: unknown;
}

export interface SetJsxPropCommand {
  kind: "jsx.set-prop";
  name: string;
  value: unknown;
  target: unknown;
}

export interface RemoveJsxPropCommand {
  kind: "jsx.remove-prop";
  name: string;
  target: unknown;
}
```

---

### `session.ts`

```ts
import type { Diagnostic } from "@comorph/types";
import type { EditCommand } from "./command";

let currentSession: EditSession | undefined;

export function getCurrentEditSession(): EditSession {
  if (!currentSession) {
    throw new Error("No active comorph edit session.");
  }

  return currentSession;
}

export function withEditSession<T>(
  session: EditSession,
  fn: () => T,
): T {
  const previous = currentSession;
  currentSession = session;

  try {
    return fn();
  } finally {
    currentSession = previous;
  }
}

export class EditSession {
  readonly commands: EditCommand[] = [];
  readonly diagnostics: Diagnostic[] = [];

  addCommand(command: EditCommand): void {
    this.commands.push(command);
  }

  addDiagnostic(diagnostic: Diagnostic): void {
    this.diagnostics.push(diagnostic);
  }

  rollback(): void {
    this.commands.length = 0;
  }

  commit(): EditCommand[] {
    return [...this.commands];
  }
}
```

---

### `signal.ts`

```ts
import type { Diagnostic } from "@comorph/types";

export class SkipEditSignal {
  readonly kind = "skip-edit";

  constructor(readonly diagnostic: Diagnostic) {}
}

export class ReviewEditSignal {
  readonly kind = "review-edit";

  constructor(readonly diagnostic: Diagnostic) {}
}

export class FailEditSignal {
  readonly kind = "fail-edit";

  constructor(readonly diagnostic: Diagnostic) {}
}

export type EditSignal =
  | SkipEditSignal
  | ReviewEditSignal
  | FailEditSignal;

export function isEditSignal(error: unknown): error is EditSignal {
  return (
    error instanceof SkipEditSignal ||
    error instanceof ReviewEditSignal ||
    error instanceof FailEditSignal
  );
}

export function signalToDiagnostic(signal: EditSignal): Diagnostic {
  return signal.diagnostic;
}
```

---

## 14. `@comorph/domain-object`

### 핵심 사용법

```ts
const cfg = object(config);

const world = cfg.take("hello.world").valueOrSkip();
cfg.set("helloWorld", world);
```

---

### `policy.ts`

```ts
export interface ObjectPolicyInput {
  followConst?: boolean;
  followSpreads?: boolean;
  followImports?: boolean;
  followFunctionReturns?: boolean;

  requireSingleConsumer?: boolean;
  maxDepth?: number;

  onMissing?: "skip" | "review" | "fail";
  onDynamic?: "skip" | "review" | "fail";
  onAmbiguous?: "skip" | "review" | "fail";
  onSpread?: "skip" | "review" | "fail";
  onMultipleConsumers?: "skip" | "review" | "fail";
  onTargetConflict?: "review" | "fail";
}

export const policy = {
  conservative: {
    followConst: false,
    followSpreads: false,
    followImports: false,
    followFunctionReturns: false,
    requireSingleConsumer: true,
    maxDepth: 1,
  } satisfies ObjectPolicyInput,

  balanced: {
    followConst: true,
    followSpreads: false,
    followImports: false,
    followFunctionReturns: false,
    requireSingleConsumer: true,
    maxDepth: 2,
  } satisfies ObjectPolicyInput,

  aggressive: {
    followConst: true,
    followSpreads: true,
    followImports: false,
    followFunctionReturns: false,
    requireSingleConsumer: true,
    maxDepth: 3,
  } satisfies ObjectPolicyInput,
};
```

---

### `result.ts`

```ts
import type {
  Diagnostic,
  ExpressionCapture,
} from "@comorph/types";
import {
  SkipEditSignal,
  ReviewEditSignal,
  FailEditSignal,
} from "@comorph/edit";

export interface ValueResult<T> {
  readonly kind: string;

  valueOrSkip(message?: string): T;
  valueOrReview(message?: string): T;
  valueOrFail(message?: string): T;
}

export interface TakenValue extends ValueResult<TakenValue> {
  readonly kind: "value";

  value(): ExpressionCapture;
  valueForAssignment(): ExpressionCapture;
  origin(): PathOrigin;
}

export interface PathOrigin {
  kind:
    | "direct-property"
    | "shorthand-property"
    | "static-computed-property"
    | "const-object";
}

export type PathTakeResult =
  | TakenValue
  | PathFailure;

export type PathFailure =
  | MissingPath
  | FromSpread
  | OverriddenBySpread
  | DynamicPath
  | AmbiguousPath
  | MultipleConsumers
  | UnsupportedPath;

export interface BasePathFailure extends ValueResult<never> {
  readonly path: string;

  skip(message?: string): never;
  review(message?: string): never;
  fail(message?: string): never;
}

export interface MissingPath extends BasePathFailure {
  readonly kind: "missing";
}

export interface FromSpread extends BasePathFailure {
  readonly kind: "from-spread";
}

export interface OverriddenBySpread extends BasePathFailure {
  readonly kind: "overridden-by-spread";
}

export interface DynamicPath extends BasePathFailure {
  readonly kind: "dynamic";
}

export interface AmbiguousPath extends BasePathFailure {
  readonly kind: "ambiguous";
}

export interface MultipleConsumers extends BasePathFailure {
  readonly kind: "multiple-consumers";
}

export interface UnsupportedPath extends BasePathFailure {
  readonly kind: "unsupported";
}
```

---

### `editor.ts`

```ts
import type {
  ExpressionCapture,
  NodeCapture,
  ObjectLikeCapture,
} from "@comorph/types";
import {
  getCurrentEditSession,
} from "@comorph/edit";
import type {
  ObjectPathInput,
} from "./path";
import {
  stringifyObjectPath,
} from "./path";
import type {
  PathTakeResult,
  TakenValue,
} from "./result";
import {
  createPathFailure,
  createTakenValue,
} from "./result";
import type {
  ObjectPolicyInput,
} from "./policy";

export type AssignableValue =
  | TakenValue
  | ExpressionCapture
  | NodeCapture
  | string
  | number
  | boolean
  | null;

export interface ObjectSetOptions {
  overwrite?: boolean;
  insert?: "preserve-order" | "first" | "last";
}

export interface ObjectEditor {
  get(path: ObjectPathInput): PathTakeResult;
  take(path: ObjectPathInput): PathTakeResult;

  set(
    path: ObjectPathInput,
    value: AssignableValue,
    options?: ObjectSetOptions,
  ): void;

  trySet(
    path: ObjectPathInput,
    value: AssignableValue,
    options?: ObjectSetOptions,
  ): PathSetResult;

  remove(path: ObjectPathInput): PathRemoveResult;
  has(path: ObjectPathInput): PathHasResult;

  raw(): unknown;
}

export type PathSetResult =
  | { kind: "ok" }
  | { kind: "target-exists"; review(message?: string): never }
  | { kind: "unsupported"; review(message?: string): never };

export type PathRemoveResult =
  | { kind: "ok" }
  | { kind: "missing" }
  | { kind: "unsupported" };

export type PathHasResult =
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "unknown" };

export class ObjectEditorImpl implements ObjectEditor {
  constructor(
    private readonly input:
      | ObjectLikeCapture
      | ExpressionCapture
      | NodeCapture,
    private readonly policy?: ObjectPolicyInput,
  ) {}

  get(path: ObjectPathInput): PathTakeResult {
    return this.resolvePath(path, false);
  }

  take(path: ObjectPathInput): PathTakeResult {
    return this.resolvePath(path, true);
  }

  set(
    path: ObjectPathInput,
    value: AssignableValue,
    options?: ObjectSetOptions,
  ): void {
    const result = this.trySet(path, value, options);

    if (result.kind !== "ok") {
      return result.review();
    }
  }

  trySet(
    path: ObjectPathInput,
    value: AssignableValue,
    _options: ObjectSetOptions = {},
  ): PathSetResult {
    const pathText = stringifyObjectPath(path);

    getCurrentEditSession().addCommand({
      kind: "object.set-property",
      path: pathText,
      value,
      target: this.input,
    });

    return { kind: "ok" };
  }

  remove(path: ObjectPathInput): PathRemoveResult {
    const pathText = stringifyObjectPath(path);

    getCurrentEditSession().addCommand({
      kind: "object.remove-property",
      path: pathText,
      target: this.input,
    });

    return { kind: "ok" };
  }

  has(path: ObjectPathInput): PathHasResult {
    const result = this.get(path);

    if (result.kind === "value") {
      return { kind: "yes" };
    }

    if (result.kind === "missing") {
      return { kind: "no" };
    }

    return { kind: "unknown" };
  }

  raw(): unknown {
    return this.input.raw();
  }

  private resolvePath(
    path: ObjectPathInput,
    take: boolean,
  ): PathTakeResult {
    const pathText = stringifyObjectPath(path);

    // TODO:
    // - inline object literal resolver
    // - nested object literal resolver
    // - local const object resolver
    // - shorthand property handling
    // - static computed key handling
    // - spread risk detection
    // - target property span validation

    const found = false;

    if (!found) {
      return createPathFailure("missing", pathText);
    }

    const expression = this.input as ExpressionCapture;

    if (take) {
      getCurrentEditSession().addCommand({
        kind: "object.remove-property",
        path: pathText,
        target: this.input,
      });
    }

    return createTakenValue({
      expression,
      origin: {
        kind: "direct-property",
      },
    });
  }
}
```

---

## 15. `@comorph/engine`

### 실행 흐름

```txt
1. transform.setup(ctx)
2. registry에 query 등록
3. 파일 parse
4. SourceIndex 생성
5. parentMap / scopeGraph 생성
6. pattern match
7. where predicate 실행
8. edit session 생성
9. edit callback 실행
10. command buffer 수집
11. patch planner 실행
12. source patch 적용
13. diagnostics 출력
```

---

### `runner.ts`

```ts
import {
  createCodemodContext,
  TransformRegistry,
  type CodemodModule,
} from "@comorph/core";
import {
  EditSession,
  isEditSignal,
  signalToDiagnostic,
  withEditSession,
} from "@comorph/edit";
import type {
  CaptureMap,
  SourceFile,
} from "@comorph/types";
import type { ParserAdapter } from "./runtime-context";
import { findMatches } from "./matcher";

export interface RunTransformOptions {
  transform: CodemodModule;
  files: readonly {
    path: string;
    source: string;
  }[];
  parser: ParserAdapter;
  write?: boolean;
}

export interface RunTransformResult {
  files: readonly RunFileResult[];
}

export interface RunFileResult {
  path: string;
  source: string;
  output: string;
  changed: boolean;
}

export async function runTransform(
  options: RunTransformOptions,
): Promise<RunTransformResult> {
  const registry = new TransformRegistry();
  const ctx = createCodemodContext(registry);

  options.transform.setup(ctx);

  const results: RunFileResult[] = [];

  for (const inputFile of options.files) {
    const parseResult = options.parser.parse({
      path: inputFile.path,
      source: inputFile.source,
      syntax: inferSyntax(inputFile.path),
    });

    const sourceFile = parseResult.file;
    const adapter = options.parser.ast;

    let output = inputFile.source;

    for (const transform of registry.transforms) {
      const matches = findMatches(
        sourceFile,
        adapter,
        transform.pattern,
      );

      for (const match of matches) {
        const whereCtx = {
          ...match.captures,
          ...match.symbols,
        };

        const pass = transform.predicates.every((predicate) => {
          return predicate(whereCtx as any);
        });

        if (!pass) continue;

        const session = new EditSession();

        try {
          withEditSession(session, () => {
            const editCtx = createEditContext(
              match.captures,
              registry,
            );

            transform.transform(editCtx as any);
          });
        } catch (error) {
          if (isEditSignal(error)) {
            session.rollback();
            registry.addDiagnostic(signalToDiagnostic(error));
            continue;
          }

          throw error;
        }

        const commands = session.commit();

        // TODO:
        // const patches = planPatches({
        //   commands,
        //   sourceFile,
        //   adapter,
        //   sourceIndex,
        // });
        //
        // output = applyPatches(output, patches);
      }
    }

    results.push({
      path: inputFile.path,
      source: inputFile.source,
      output,
      changed: output !== inputFile.source,
    });
  }

  return {
    files: results,
  };
}

function createEditContext<Captures extends CaptureMap>(
  captures: Captures,
  registry: TransformRegistry,
): Captures {
  return {
    ...captures,

    skip(reason: unknown): never {
      throw reasonToSignal("skip", reason);
    },

    review(reason: unknown): never {
      throw reasonToSignal("review", reason);
    },

    fail(reason: unknown): never {
      throw reasonToSignal("fail", reason);
    },

    diagnostic(input: any): void {
      registry.addDiagnostic(input);
    },
  } as Captures;
}

function reasonToSignal(
  _kind: "skip" | "review" | "fail",
  reason: unknown,
): never {
  throw reason;
}

function inferSyntax(path: string): "js" | "jsx" | "ts" | "tsx" {
  if (path.endsWith(".tsx")) return "tsx";
  if (path.endsWith(".ts")) return "ts";
  if (path.endsWith(".jsx")) return "jsx";
  return "js";
}
```

---

## 16. `@comorph/patch`

### Patch 원칙

```txt
1. AST mutation을 하지 않는다.
2. source patch 기반으로 최소 수정한다.
3. Span은 직접 patch에 쓰지 않는다.
4. Span은 SourceIndex를 통해 PatchRange로 변환한다.
5. span이 없는 node는 자동 수정하지 않는다.
6. comment-sensitive case는 MVP에서 review로 보낼 수 있다.
```

---

### `patch.ts`

```ts
import type { PatchRange } from "@comorph/types";

export interface SourcePatch {
  range: PatchRange;
  replacement: string;
}
```

---

### `apply.ts`

```ts
import type { SourcePatch } from "./patch";

export function applyPatches(
  source: string,
  patches: readonly SourcePatch[],
): string {
  const sorted = [...patches].sort(
    (a, b) => b.range.start - a.range.start,
  );

  let output = source;

  for (const patch of sorted) {
    output =
      output.slice(0, patch.range.start) +
      patch.replacement +
      output.slice(patch.range.end);
  }

  return output;
}
```

---

### `planner.ts`

```ts
import type { EditCommand } from "@comorph/edit";
import type {
  SourceFile,
  Diagnostic,
} from "@comorph/types";
import type {
  AstAdapter,
  SourceIndex,
} from "@comorph/ast";
import type { SourcePatch } from "./patch";

export interface PatchPlannerContext<RawNode = unknown> {
  sourceFile: SourceFile<RawNode>;
  adapter: AstAdapter<RawNode>;
  sourceIndex: SourceIndex;
}

export interface PatchPlan {
  patches: SourcePatch[];
  diagnostics: Diagnostic[];
}

export function planPatches<RawNode>(
  ctx: PatchPlannerContext<RawNode>,
  commands: readonly EditCommand[],
): PatchPlan {
  const patches: SourcePatch[] = [];
  const diagnostics: Diagnostic[] = [];

  for (const command of commands) {
    switch (command.kind) {
      case "object.remove-property":
        // TODO:
        // 1. resolve property node
        // 2. adapter.span(propertyNode)
        // 3. sourceIndex.toPatchRange(span)
        // 4. expand patch range for comma/indentation
        // 5. comment-sensitive check
        break;

      case "object.set-property":
        // TODO:
        // 1. resolve insertion parent
        // 2. compute insertion point
        // 3. preserve indentation
        // 4. stringify assignable value
        break;

      case "jsx.set-prop":
        // TODO
        break;

      case "import.add":
        // TODO
        break;
    }
  }

  return {
    patches,
    diagnostics,
  };
}
```

---

## 17. Object path migration behavior

목표:

```txt
config.hello.world -> config.helloWorld
```

---

### Case 1. 기본 object

before:

```ts
defineConfig({
  hello: {
    world: true,
  },
});
```

after:

```ts
defineConfig({
  helloWorld: true,
});
```

---

### Case 2. nested object에 다른 property 있음

before:

```ts
defineConfig({
  hello: {
    world: true,
    name: "yein",
  },
});
```

after:

```ts
defineConfig({
  hello: {
    name: "yein",
  },
  helloWorld: true,
});
```

---

### Case 3. shorthand

before:

```ts
const world = true;

defineConfig({
  hello: {
    world,
  },
});
```

after:

```ts
const world = true;

defineConfig({
  helloWorld: world,
});
```

---

### Case 4. source 뒤 spread

before:

```ts
defineConfig({
  hello: {
    world: true,
    ...base,
  },
});
```

diagnostic:

```txt
review[path.overridden-by-spread]
  hello.world 값이 뒤쪽 spread에 의해 덮일 수 있습니다.
```

---

### Case 5. target already exists

before:

```ts
defineConfig({
  hello: {
    world: true,
  },
  helloWorld: false,
});
```

diagnostic:

```txt
review[path.target-exists]
  helloWorld 옵션이 이미 존재합니다.
```

---

### Case 6. span missing

diagnostic:

```txt
review[patch.missing-span]
  hello.world property의 source span을 확정할 수 없어 자동 수정하지 않았습니다.
```

---

## 18. Public API 최종 이미지

```ts
import {
  codemod,
  call,
  capture,
  object,
  policy,
} from "comorph";

export default codemod("vite-config-migration", ({ files }) => {
  files.ts()
    .use(policy.balanced)
    .find(call`defineConfig(${capture.objectLike("config")})`)
    .where(({ defineConfig }) => {
      return defineConfig.importedFrom("vite");
    })
    .edit(({ config }) => {
      const cfg = object(config);

      const world = cfg.take("hello.world").valueOrSkip();
      cfg.set("helloWorld", world);
    });
});
```

---

## 19. MVP 범위

### 포함

```txt
Monorepo:
- packages/comorph
- packages/types
- packages/ast
- packages/core
- packages/pattern
- packages/edit
- packages/domain-object
- packages/engine
- packages/parser-oxc
- packages/patch
- packages/test-utils

Pattern:
- capture()
- capture.objectLike()
- capture.node()
- call``
- objectExpr``
- duplicate capture name runtime validation

Core:
- codemod()
- files.ts()
- find()
- where()
- edit()

Edit:
- EditSession
- command buffer
- SkipEditSignal
- valueOrSkip()

AST:
- AstAdapter
- Span
- SourceIndex
- PatchRange

Object:
- object()
- cfg.get()
- cfg.take()
- cfg.set()
- cfg.remove()
- direct nested object path

Patch:
- object property remove
- object property set
- empty parent object cleanup
```

---

### 제외

```txt
- TypeScript checker integration
- cross-file analysis
- function return analysis
- imported object rewrite
- full spread flattening
- full JSX children capture
- namespace import migration
- type-only import merge
- full comment movement
- AST mutation + full printer
```

---

## 20. 구현 순서

### Phase 1. Monorepo foundation

```txt
1. pnpm workspace
2. tsconfig paths
3. @comorph/types
4. @comorph/ast
5. @comorph/edit
6. @comorph/pattern
7. @comorph/core
8. comorph facade
```

목표:

```ts
import { codemod, call, capture } from "comorph";

export default codemod("demo", ({ files }) => {
  files.ts()
    .find(call`foo(${capture("x")})`)
    .edit(({ x }) => {
      void x;
    });
});
```

---

### Phase 2. Capture & pattern validation

```txt
1. capture type inference
2. capture.node nested capture flatten
3. duplicate capture name runtime error
4. duplicate capture fixture
```

목표:

```ts
expr`${capture("x")} + ${capture("x")}`;
```

실행 시:

```txt
error[capture.duplicate-name]
  Duplicate capture name "x" is not allowed.
```

---

### Phase 3. Parser / AST adapter

```txt
1. @comorph/parser-oxc
2. OXC adapter span()
3. SourceIndex
4. AST traversal
5. parentMap
```

목표:

```txt
OXC AST를 parser-agnostic하게 순회할 수 있다.
모든 patch 대상 node는 Span을 반환한다.
```

---

### Phase 4. call matcher MVP

```txt
1. call`` compile
2. placeholder AST
3. CallExpression match
4. capture extraction
5. defineConfig({...}) fixture 통과
```

---

### Phase 5. Object domain MVP

```txt
1. object(config)
2. direct object literal resolver
3. nested path resolver
4. cfg.take()
5. cfg.set()
6. valueOrSkip()
```

목표:

```ts
const world = cfg.take("hello.world").valueOrSkip();
cfg.set("helloWorld", world);
```

---

### Phase 6. Patch MVP

```txt
1. object.remove-property command -> patch
2. object.set-property command -> patch
3. SourceIndex span conversion
4. comma / indentation handling
5. empty parent object cleanup
```

---

### Phase 7. Diagnostics MVP

```txt
1. path.missing
2. path.target-exists
3. path.from-spread
4. path.overridden-by-spread
5. patch.missing-span
```

---

### Phase 8. JSX / imports

```txt
1. limited jsx`` support
2. jsxProps()
3. importDecl``
4. imports().addDefault()
5. import specifier remove
```

---

## 21. 최종 불변식

```txt
1. capture name은 pattern tree 전체에서 전역 유일하다.
2. capture 중복은 절대 허용하지 않는다.
3. capture는 equality constraint가 아니다.
4. domain layer는 raw AST shape에 직접 의존하지 않는다.
5. 모든 AST 접근은 AstAdapter를 거친다.
6. 모든 위치 정보는 Span으로 표현한다.
7. 모든 patch는 PatchRange로만 적용한다.
8. Span -> PatchRange 변환은 SourceIndex만 수행한다.
9. span이 없는 node는 자동 수정하지 않는다.
10. source scanning으로 span을 추측하지 않는다.
11. edit block은 implicit transaction이다.
12. domain API는 AST를 즉시 mutate하지 않고 command를 기록한다.
13. automatic fix는 보수적으로, diagnostic은 넓게 제공한다.
```

---

## 22. 최종 결론

`comorph`의 최종 구조는 다음과 같다.

```txt
Pattern API
  call`defineConfig(${capture.objectLike("config")})`

Capture API
  globally unique capture names

Parser Backend
  OXC default
  Babel/SWC optional

AST Layer
  AstAdapter
  Span
  SourceIndex
  NodeHandle

Edit Layer
  implicit transaction
  command buffer
  valueOrSkip signal

Domain Layer
  object()
  jsxProps()
  imports()

Patch Layer
  command -> source patch
  Span -> PatchRange

Diagnostics
  changed / skipped / review / failed
```

한 줄 요약:

```txt
comorph는 ESTree-compatible하게 보이는 code-first codemod framework지만,
내부는 parser-agnostic AstAdapter와 Span 기반 patch architecture로 동작한다.
```

최종 DX는 이것이다.

```ts
const cfg = object(config);

const world = cfg.take("hello.world").valueOrSkip();
cfg.set("helloWorld", world);
```

사용자는 AST를 직접 만지지 않는다.
comorph는 AST를 이해하고, 수정 가능하면 바꾸고, 위험하면 친절하게 설명한다.
