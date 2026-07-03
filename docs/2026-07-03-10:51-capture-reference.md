# `capture.reference()` 설계서

## 0. 목적

`capture.reference()`는 pattern 안의 식별자, callee, member object, import/export reference 등을 **타입 안전한 semantic reference**로 capture하기 위한 API다.

기존 문제:

```ts
files
  .ts()
  .find(call`defineConfig(${capture.objectLike("config")})`)
  .where(({ defineConfig }) => {
    return defineConfig.importedFrom("vite");
  });
```

이 코드에서 `defineConfig`는 capture가 아니다.
template literal 안의 일반 identifier text일 뿐이다.

현재 `WhereContext`가 다음 형태라면:

```ts
type WhereContext<Captures> = Captures & SemanticContext;

interface SemanticContext {
  [symbolName: string]: any;
}
```

`defineConfig`는 타입 시스템이 알 수 없는 임의 key가 되고, 결국 `any`가 된다.

`capture.reference()`의 목표는 이 문제를 다음처럼 해결하는 것이다.

```ts
files
  .ts()
  .find(
    call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`,
  )
  .where(({ defineConfig }) => {
    return defineConfig.importedFrom("vite", "defineConfig");
  })
  .edit(({ config }) => {
    const cfg = object(config);

    const world = cfg.take("hello.world").valueOrSkip();
    cfg.set("helloWorld", world);
  });
```

여기서 `defineConfig`는 `any`가 아니라 `ReferenceCapture`로 추론되어야 한다.

---

# 1. 핵심 결정

```txt
1. reference는 일반 NodeCapture가 아니라 SemanticReferenceCapture다.
2. reference capture는 where()와 edit() context에 모두 노출된다.
3. reference capture는 source mutation 대상이 아니라 semantic guard 대상이다.
4. capture.reference("defineConfig")의 첫 번째 인자는 context key다.
5. 기본적으로 reference capture는 reference-like node를 match한다.
6. identifier name 제한은 option으로 명시할 수 있다.
7. JS Profile에서는 shorthand로 capture.reference("defineConfig")가 expectedName도 "defineConfig"인 것처럼 동작하게 할 수 있다.
8. Core Spec에서는 reference-like trait 기반으로 추상화한다.
```

---

# 2. API

## 2.1 기본 API

```ts
capture.reference<Name extends string>(
  name: Name,
): Capture<Name, ReferenceCapture>;
```

사용 예시:

```ts
call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`
```

이 경우 `where()` context:

```ts
{
  defineConfig: ReferenceCapture;
  config: ObjectLikeCapture;
}
```

---

## 2.2 옵션 API

```ts
capture.reference<Name extends string>(
  name: Name,
  options?: ReferenceCaptureOptions,
): Capture<Name, ReferenceCapture>;
```

```ts
export interface ReferenceCaptureOptions {
  expectedName?: string;
  kind?: ReferenceKind | readonly ReferenceKind[];
}
```

```ts
export type ReferenceKind =
  | "identifier"
  | "member"
  | "call-callee"
  | "import-specifier"
  | "export-specifier";
```

예시:

```ts
capture.reference("callee", {
  expectedName: "defineConfig",
  kind: "call-callee",
});
```

이 경우 context key는 `callee`다.

```ts
.where(({ callee }) => {
  return callee.importedFrom("vite", "defineConfig");
})
```

---

## 2.3 JS Profile shorthand

JS Profile에서는 다음을 shorthand로 취급한다.

```ts
capture.reference("defineConfig")
```

의미:

```ts
capture.reference("defineConfig", {
  expectedName: "defineConfig",
})
```

즉, JS Profile에서 이 패턴은 `defineConfig`라는 identifier reference를 구조적으로 찾고, 동시에 `where()` context에 `defineConfig: ReferenceCapture`를 제공한다.

---

# 3. 타입 설계

## 3.1 CaptureType 확장

현재 capture type은 대략 다음 범위다.

```ts
type CaptureType =
  | "expression"
  | "node"
  | "object-like"
  | "optional";
```

여기에 `"reference"`를 추가한다.

```ts
export type CaptureType =
  | "expression"
  | "node"
  | "object-like"
  | "optional"
  | "reference";
```

---

## 3.2 ReferenceCapture

```ts
export interface ReferenceCapture<RawNode = unknown>
  extends NodeCapture<RawNode> {
  readonly referenceBrand: true;

  name(): string;

  binding(): BindingReference<RawNode> | undefined;

  importedFrom(source: string, imported?: string): boolean;

  importedAsDefaultFrom(source: string): boolean;

  importedAsNamespaceFrom(source: string): boolean;

  isLocalBinding(): boolean;

  isGlobal(): boolean;

  isShadowed(): boolean;

  declaration(): NodeCapture<RawNode> | undefined;

  references(): readonly ReferenceCapture<RawNode>[];
}
```

`ReferenceCapture`는 `NodeCapture`를 확장하지만, 주요 목적은 mutation이 아니라 semantic query다.

```txt
ReferenceCapture는 replaceWith/remove를 지원할 수 있지만,
기본 권장 사용처는 where() semantic guard다.
```

---

## 3.3 BindingReference

```ts
export type BindingKind =
  | "import"
  | "const"
  | "let"
  | "var"
  | "function"
  | "class"
  | "parameter"
  | "global"
  | "unknown";
```

```ts
export interface BindingReference<RawNode = unknown> {
  name(): string;

  kind(): BindingKind;

  declaration(): NodeCapture<RawNode> | undefined;

  references(): readonly ReferenceCapture<RawNode>[];

  isImport(): boolean;

  importBinding(): ImportBinding | undefined;

  isShadowedAt(node: NodeCapture<RawNode>): boolean;
}
```

---

## 3.4 ImportBinding

```ts
export type ImportBindingKind =
  | "default"
  | "named"
  | "namespace";
```

```ts
export interface ImportBinding {
  source: string;
  kind: ImportBindingKind;
  imported: string | "default" | "*";
  local: string;
}
```

예시:

```ts
import { defineConfig } from "vite";
```

```ts
{
  source: "vite",
  kind: "named",
  imported: "defineConfig",
  local: "defineConfig",
}
```

```ts
import { defineConfig as dc } from "vite";
```

```ts
{
  source: "vite",
  kind: "named",
  imported: "defineConfig",
  local: "dc",
}
```

```ts
import defineConfig from "vite";
```

```ts
{
  source: "vite",
  kind: "default",
  imported: "default",
  local: "defineConfig",
}
```

---

# 4. Pattern 타입 변경

## 4.1 기존 문제

현재 `Pattern`은 capture map만 들고 있다.

```ts
export interface Pattern<Captures extends CaptureMap = CaptureMap> {
  readonly captures: Captures;
}
```

이 구조에서는 capture로 명시된 것만 context에 들어간다.

`defineConfig` 같은 literal identifier는 capture가 아니기 때문에 타입으로 표현되지 않는다.

---

## 4.2 변경안

`reference`도 capture map에 포함한다.

```ts
capture.reference("defineConfig")
```

는 다음 capture map을 만든다.

```ts
{
  defineConfig: ReferenceCapture;
}
```

따라서 별도 `ReferenceMap`을 둘 필요 없이, 초기 구현에서는 기존 `CaptureMap` 안에 `ReferenceCapture`를 넣는 것이 단순하다.

```ts
Pattern<{
  defineConfig: ReferenceCapture;
  config: ObjectLikeCapture;
}>
```

---

## 4.3 Capture API 타입

```ts
export interface CaptureApi {
  <Name extends string>(
    name: Name,
  ): Capture<Name, ExpressionCapture>;

  node<Name extends string>(
    name: Name,
  ): Capture<Name, NodeCapture>;

  expression<Name extends string>(
    name: Name,
  ): Capture<Name, ExpressionCapture>;

  objectLike<Name extends string>(
    name: Name,
  ): Capture<Name, ObjectLikeCapture>;

  reference<Name extends string>(
    name: Name,
    options?: ReferenceCaptureOptions,
  ): Capture<Name, ReferenceCapture>;
}
```

---

## 4.4 Inference 예시

```ts
const pattern =
  call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`;
```

추론 결과:

```ts
Pattern<{
  defineConfig: ReferenceCapture;
  config: ObjectLikeCapture;
}>
```

따라서:

```ts
files.ts()
  .find(pattern)
  .where(({ defineConfig, config }) => {
    defineConfig.importedFrom("vite", "defineConfig");
    config.expression();

    return true;
  });
```

`defineConfig`와 `config` 모두 타입 안전하다.

---

# 5. Matcher 동작

## 5.1 Core 동작

`capture.reference(name)`는 다음 조건을 만족하는 node와 match된다.

```txt
- node가 reference-like trait를 가진다.
- options.kind가 있으면 해당 reference kind와 호환된다.
- options.expectedName이 있으면 reference name이 일치한다.
```

Core trait:

```ts
type NodeTrait =
  | "reference-like"
  | "binding-like"
  | "identifier"
  | "call-like"
  | "member-like";
```

---

## 5.2 JS Profile 동작

JS Profile에서 `reference-like`는 다음 node를 포함한다.

```txt
- Identifier used as expression reference
- CallExpression.callee가 Identifier인 경우
- MemberExpression object/property 중 reference position
- ImportSpecifier local/imported identifier
- ExportSpecifier local/exported identifier
```

단, v1에서는 가장 중요한 범위만 지원한다.

```txt
JS Profile v1 지원:
- CallExpression.callee Identifier
- Identifier expression reference
- MemberExpression reference
- ImportSpecifier reference
- ExportSpecifier reference
```

---

## 5.3 `call` pattern에서의 reference

예시:

```ts
call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`
```

매칭 대상:

```ts
defineConfig({
  hello: {
    world: true,
  },
});
```

matcher 동작:

```txt
1. pattern kind가 call이므로 target candidate는 CallExpression.
2. callee 위치에 capture.reference("defineConfig") placeholder가 있다.
3. target callee가 Identifier인지 확인한다.
4. JS Profile shorthand에 의해 expectedName = "defineConfig"로 확인한다.
5. callee Identifier를 ReferenceCapture로 저장한다.
6. 첫 번째 argument가 object-like인지 확인한다.
7. config를 ObjectLikeCapture로 저장한다.
```

결과:

```ts
{
  defineConfig: ReferenceCapture;
  config: ObjectLikeCapture;
}
```

---

## 5.4 expectedName 없는 reference

```ts
call`${capture.reference("callee", { kind: "call-callee" })}(${capture.objectLike("config")})`
```

이 패턴은 모든 call callee를 capture할 수 있다.

```ts
defineConfig({})
createConfig({})
foo({})
```

이후 `where()`에서 semantic guard로 거른다.

```ts
.where(({ callee }) => {
  return callee.importedFrom("vite", "defineConfig");
})
```

이 형태는 alias까지 자연스럽게 지원한다.

```ts
import { defineConfig as dc } from "vite";

dc({});
```

`callee.name()`은 `"dc"`지만, `callee.importedFrom("vite", "defineConfig")`는 true가 될 수 있다.

---

# 6. `where()` Context 변경

## 6.1 기존 제거 대상

다음 구조는 제거한다.

```ts
export interface SemanticContext {
  [symbolName: string]: any;
}
```

이 구조는 타입 안전성을 깨뜨린다.

---

## 6.2 변경안

`WhereContext`는 capture map만 기반으로 만든다.

```ts
export type WhereContext<Captures extends CaptureMap> =
  Captures & {
    symbols: SymbolContext;
  };
```

`symbols`는 escape hatch다.

```ts
export interface SymbolContext {
  reference(name: string): ReferenceCapture | undefined;
  references(name: string): readonly ReferenceCapture[];
}
```

즉, strongly typed path:

```ts
.where(({ defineConfig }) => {
  return defineConfig.importedFrom("vite", "defineConfig");
})
```

escape hatch:

```ts
.where(({ symbols }) => {
  return symbols.reference("defineConfig")?.importedFrom("vite", "defineConfig") === true;
})
```

---

## 6.3 EditContext

`edit()` context도 capture map을 그대로 받는다.

```ts
export type EditContext<Captures extends CaptureMap> =
  Captures & EditControlContext;
```

따라서 `ReferenceCapture`도 edit에서 접근 가능하다.

```ts
.edit(({ defineConfig, config }) => {
  defineConfig.diagnostic({
    code: "reference.matched",
    message: "Matched defineConfig call.",
  });

  const cfg = object(config);
});
```

다만 reference mutation은 권장하지 않는다.
이름 변경 같은 작업은 별도 `rename()` API가 생긴 뒤 지원하는 것이 좋다.

---

# 7. Semantic 동작

## 7.1 importedFrom

```ts
reference.importedFrom(source: string, imported?: string): boolean;
```

동작:

```txt
1. reference의 binding을 찾는다.
2. binding이 import binding인지 확인한다.
3. source가 일치하는지 확인한다.
4. imported 인자가 있으면 imported symbol name도 확인한다.
5. shadowed reference이면 false를 반환한다.
```

---

## 7.2 예시

### Named import

```ts
import { defineConfig } from "vite";

defineConfig({});
```

```ts
defineConfig.importedFrom("vite", "defineConfig") === true
```

---

### Aliased named import

```ts
import { defineConfig as dc } from "vite";

dc({});
```

```ts
dc.importedFrom("vite", "defineConfig") === true
```

이 케이스를 지원하려면 다음 pattern이 더 적절하다.

```ts
call`${capture.reference("callee", {
  kind: "call-callee",
})}(${capture.objectLike("config")})`
```

```ts
.where(({ callee }) => {
  return callee.importedFrom("vite", "defineConfig");
})
```

---

### Wrong imported name

```ts
import { foo as defineConfig } from "vite";

defineConfig({});
```

```ts
defineConfig.importedFrom("vite", "defineConfig") === false
defineConfig.importedFrom("vite", "foo") === true
```

---

### Default import

```ts
import defineConfig from "vite";

defineConfig({});
```

```ts
defineConfig.importedAsDefaultFrom("vite") === true
defineConfig.importedFrom("vite", "defineConfig") === false
```

---

### Shadowing

```ts
import { defineConfig } from "vite";

function demo() {
  const defineConfig = (x) => x;
  defineConfig({});
}
```

안쪽 call의 reference:

```ts
defineConfig.importedFrom("vite", "defineConfig") === false
defineConfig.isLocalBinding() === true
defineConfig.isShadowed() === true
```

---

# 8. Name Matching Policy

`capture.reference("defineConfig")`에서 `"defineConfig"`가 무엇을 의미하는지 명확히 해야 한다.

## 8.1 기본 정책

JS Profile에서는 다음을 기본값으로 한다.

```ts
capture.reference("defineConfig")
```

의미:

```ts
capture.reference("defineConfig", {
  expectedName: "defineConfig",
})
```

즉:

```txt
- context key: defineConfig
- expected local reference name: defineConfig
```

이 방식은 기존 DX와 가장 비슷하다.

---

## 8.2 alias-friendly 정책

alias까지 폭넓게 처리하려면 expectedName을 지정하지 않는다.

```ts
capture.reference("callee", {
  kind: "call-callee",
})
```

그리고 semantic guard로 처리한다.

```ts
.where(({ callee }) => {
  return callee.importedFrom("vite", "defineConfig");
})
```

이 방식은 다음 케이스까지 잡는다.

```ts
import { defineConfig as dc } from "vite";

dc({});
```

---

## 8.3 추천 가이드

```txt
정확히 local name까지 일치해야 하는 migration:
- capture.reference("defineConfig")

import alias까지 지원해야 하는 migration:
- capture.reference("callee", { kind: "call-callee" })
- where(({ callee }) => callee.importedFrom("vite", "defineConfig"))
```

---

# 9. Duplicate Capture Name Rule

`capture.reference()`도 일반 capture와 동일하게 duplicate name 금지 규칙을 따른다.

금지:

```ts
call`${capture.reference("defineConfig")}(${capture.objectLike("defineConfig")})`
```

금지:

```ts
call`${capture.reference("x")}(${capture.expression("x")})`
```

금지:

```ts
const ref = capture.reference("callee");

call`${ref}(${ref})`;
```

허용:

```ts
call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`
```

허용:

```ts
call`${capture.reference("callee")}(${capture.objectLike("config")})`
```

---

# 10. Pattern Source Generation

`capture.reference()`가 template placeholder로 들어갈 때, pattern compiler는 문법적으로 유효한 placeholder를 삽입해야 한다.

JS Profile 예시:

```ts
call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`
```

compile source:

```ts
__COMORPH_CAPTURE_0__(__COMORPH_CAPTURE_1__)
```

capture metadata:

```ts
[
  {
    index: 0,
    name: "defineConfig",
    captureType: "reference",
    expectedName: "defineConfig",
    positionHint: "call-callee",
  },
  {
    index: 1,
    name: "config",
    captureType: "object-like",
    positionHint: "call-argument",
  },
]
```

matcher는 placeholder node의 position과 capture metadata를 함께 보고 target node를 capture한다.

---

# 11. Position Hint

`capture.reference()`는 template 위치를 통해 reference kind를 추론할 수 있다.

```ts
export type ReferencePositionHint =
  | "call-callee"
  | "call-argument"
  | "member-object"
  | "member-property"
  | "standalone-expression"
  | "import-specifier"
  | "export-specifier"
  | "unknown";
```

예시:

```ts
call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`
```

position hint:

```txt
call-callee
```

이 hint는 `ReferenceCapture.kind()` 또는 matcher filtering에 사용될 수 있다.

---

# 12. Runtime Capture 생성

```ts
export class RuntimeReferenceCapture<RawNode>
  implements ReferenceCapture<RawNode>
{
  readonly referenceBrand = true as const;

  constructor(
    private readonly runtime: CaptureRuntime<RawNode>,
    readonly node: RawNode,
    readonly file: SourceFile<RawNode>,
    private readonly referenceName: string,
    private readonly positionHint: ReferencePositionHint,
  ) {}

  name(): string {
    return this.referenceName;
  }

  binding(): BindingReference<RawNode> | undefined {
    return this.runtime.semanticModel.bindingForReference(this.node);
  }

  importedFrom(source: string, imported?: string): boolean {
    const binding = this.binding();
    const importBinding = binding?.importBinding();

    if (importBinding === undefined) {
      return false;
    }

    if (importBinding.source !== source) {
      return false;
    }

    if (imported === undefined) {
      return true;
    }

    return importBinding.imported === imported;
  }

  importedAsDefaultFrom(source: string): boolean {
    const importBinding = this.binding()?.importBinding();

    return importBinding?.source === source &&
      importBinding.kind === "default";
  }

  importedAsNamespaceFrom(source: string): boolean {
    const importBinding = this.binding()?.importBinding();

    return importBinding?.source === source &&
      importBinding.kind === "namespace";
  }

  isLocalBinding(): boolean {
    const kind = this.binding()?.kind();

    return kind !== undefined &&
      kind !== "import" &&
      kind !== "global" &&
      kind !== "unknown";
  }

  isGlobal(): boolean {
    return this.binding()?.kind() === "global";
  }

  isShadowed(): boolean {
    return this.runtime.semanticModel.isShadowedReference(this.node);
  }

  declaration(): NodeCapture<RawNode> | undefined {
    return this.binding()?.declaration();
  }

  references(): readonly ReferenceCapture<RawNode>[] {
    return this.binding()?.references() ?? [];
  }

  raw(): RawNode {
    return this.node;
  }

  span(): Span | undefined {
    return this.runtime.adapter.span(this.node);
  }

  replaceWith(value: unknown): void {
    this.runtime.editSession.addCommand({
      kind: "node.replace",
      target: this,
      value,
    });
  }

  remove(): void {
    this.runtime.editSession.addCommand({
      kind: "node.remove",
      target: this,
    });
  }
}
```

---

# 13. Semantic Model Requirements

`capture.reference()`를 제대로 지원하려면 matcher만으로는 부족하다.
최소 semantic model이 필요하다.

## 13.1 JS Profile v1 Minimal Semantic Model

```txt
필수:
- import declaration 수집
- local/imported/default/namespace binding 구분
- identifier reference -> import binding 연결
- call callee identifier reference 연결

선택:
- block/function scope shadowing
```

## 13.2 JS Profile v1.1 Semantic Model

```txt
추가:
- lexical scope graph
- local variable/function/class/parameter binding
- shadowing 판정
- references() 수집
```

---

# 14. Implementation Plan

## Phase 1. 타입 모델

```txt
1. CaptureType에 "reference" 추가
2. ReferenceCapture 타입 추가
3. ReferenceCaptureOptions 추가
4. capture.reference() API 추가
5. Pattern inference 테스트 추가
```

Acceptance:

```ts
const p = call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`;

type Captures = PatternCaptures<typeof p>;

// expected:
// {
//   defineConfig: ReferenceCapture;
//   config: ObjectLikeCapture;
// }
```

---

## Phase 2. SemanticContext any 제거

```txt
1. SemanticContext의 [string]: any 제거
2. WhereContext를 Captures & { symbols: SymbolContext }로 변경
3. 기존 tests 중 암묵적 symbol 접근을 capture.reference 기반으로 변경
4. symbols.reference(name) escape hatch 제공
```

Acceptance:

```ts
.find(call`defineConfig(${capture.objectLike("config")})`)
.where(({ defineConfig }) => {
  // @ts-expect-error
  defineConfig.importedFrom("vite");
});
```

---

## Phase 3. Matcher support

```txt
1. reference placeholder compile metadata 추가
2. call callee position hint 추론
3. target node가 reference-like인지 검사
4. expectedName 검사
5. RuntimeReferenceCapture 생성
```

Acceptance:

```ts
call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`
```

matches:

```ts
defineConfig({});
```

does not match:

```ts
createConfig({});
```

---

## Phase 4. Alias-friendly matching

```txt
1. capture.reference("callee", { kind: "call-callee" }) 지원
2. expectedName 없는 reference capture는 모든 identifier callee match
3. where에서 importedFrom("vite", "defineConfig")로 필터링
```

Acceptance:

```ts
import { defineConfig as dc } from "vite";

dc({});
```

matches:

```ts
call`${capture.reference("callee", { kind: "call-callee" })}(${capture.objectLike("config")})`
```

and:

```ts
callee.importedFrom("vite", "defineConfig") === true
```

---

## Phase 5. Semantic import binding 정확도

```txt
1. import binding map을 Map<local, ImportBinding[]>로 변경
2. named/default/namespace 구분
3. imported name 확인
4. importedFrom(source, imported?) 구현
5. importedAsDefaultFrom()
6. importedAsNamespaceFrom()
```

Acceptance:

```txt
import { defineConfig } from "vite" -> importedFrom("vite", "defineConfig") true
import { foo as defineConfig } from "vite" -> importedFrom("vite", "defineConfig") false
import { defineConfig as dc } from "vite" -> dc.importedFrom("vite", "defineConfig") true
import defineConfig from "vite" -> importedAsDefaultFrom("vite") true
```

---

## Phase 6. Scope shadowing

```txt
1. parent map 기반 lexical scope graph 생성
2. function/block/program scope 구분
3. binding declaration 수집
4. identifier reference resolution
5. local shadowing 감지
```

Acceptance:

```ts
import { defineConfig } from "vite";

function demo() {
  const defineConfig = (x) => x;
  defineConfig({});
}
```

inside call:

```ts
defineConfig.importedFrom("vite", "defineConfig") === false
defineConfig.isLocalBinding() === true
defineConfig.isShadowed() === true
```

---

# 15. Migration Guide

기존:

```ts
files
  .ts()
  .find(call`defineConfig(${capture.objectLike("config")})`)
  .where(({ defineConfig }) => {
    return defineConfig.importedFrom("vite");
  });
```

변경:

```ts
files
  .ts()
  .find(
    call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`,
  )
  .where(({ defineConfig }) => {
    return defineConfig.importedFrom("vite", "defineConfig");
  });
```

alias까지 지원하려면:

```ts
files
  .ts()
  .find(
    call`${capture.reference("callee", {
      kind: "call-callee",
    })}(${capture.objectLike("config")})`,
  )
  .where(({ callee }) => {
    return callee.importedFrom("vite", "defineConfig");
  });
```

---

# 16. Non-goals

```txt
- TypeScript type checker 기반 symbol resolution
- cross-file import tracing
- namespace member call resolution: vite.defineConfig()
- destructuring alias data-flow
- arbitrary expression callee semantic resolution
- automatic rename refactor
```

이들은 v1 이후 scope다.

---

# 17. 최종 결론

`capture.reference()`는 단순히 `any`를 없애기 위한 타입 트릭이 아니다.

이 API는 comorph에서 다음 경계를 명확히 만든다.

```txt
capture.objectLike("config")
- 수정 대상 value capture

capture.reference("defineConfig")
- semantic guard 대상 symbol/reference capture
```

최종 권장 API:

```ts
files
  .ts()
  .find(
    call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`,
  )
  .where(({ defineConfig }) => {
    return defineConfig.importedFrom("vite", "defineConfig");
  })
  .edit(({ config }) => {
    const cfg = object(config);

    const world = cfg.take("hello.world").valueOrSkip();
    cfg.set("helloWorld", world);
  });
```

이렇게 하면 `defineConfig`는 더 이상 `any`가 아니고, `ReferenceCapture`로 정확히 추론된다.

comorph의 스펙 관점에서는 다음 원칙을 따른다.

```txt
literal identifier를 암묵적으로 where context에 주입하지 않는다.
semantic reference가 필요하면 capture.reference()로 명시한다.
```
