# Comorph 최소 개선 구현 결과

## 범위

`2026-07-08-10:20-next-plan.md`의 최종 포함 범위 중 실제 migration 전환을 막는 capability를 순차적으로 구현했다.

```txt
P0. Object final-state planner 일부
P1. ObjectEditor parent auto-creation
P2. Object entries / takeEntries
P3. Builder 타입 호환
P4. Read-only querySource
P5. Program-level insertion / local name picking
P6. Import binding query / import rename
P7. Array replaceAll 안정화
```

기존 구현에는 이미 `entries()`, ordered `objectValue`, `arrayValue`, `property`, `spread`, 일부 object edit 합성, `arrayElements().replaceAll()`이 존재했다. 첫 번째 변경은 누락된 P1/P2 public 동작과 object planner 합성 안정화에 집중했고, 두 번째 변경은 P3-P7의 남은 public API와 최종 상태 병합을 추가했다.

## 테스트 우선 추가

다음 실패 테스트를 먼저 추가했다.

```txt
packages/comorph/tests/object-advanced.test.ts
- set()이 missing parent object를 기본 생성하는지
- 같은 missing parent 아래 여러 set()이 중복 key 없이 병합되는지
- createParents: false가 기존 conservative 동작을 유지하는지
- takeEntries()가 entries를 반환하고 source object를 제거하는지

tests/types/public-api.test-d.ts
- set(..., { createParents: false }) public 타입
- builder 결과를 set() value로 전달하는 타입
- takeEntries() 반환 타입
- querySource() / ReadonlyMatchedQuery 타입
- EditContext.file helper 타입
- ImportBindingHandle 타입
```

## 구현 내용

`ObjectEditor.set()`은 기본적으로 missing intermediate object를 생성한다.

```ts
obj.set("test.server.deps.external", value);
```

보수적인 migration은 기존처럼 parent 생성 없이 unsupported로 처리할 수 있다.

```ts
obj.trySet("test.server.deps.external", value, {
  createParents: false,
});
```

구현은 가장 깊게 존재하는 object를 찾고, 누락된 path suffix를 `object.set-property` command의 `propertyPath`로 planner에 넘긴다. planner는 같은 target object에 들어온 nested insertion들을 property tree로 합성한다.

예:

```ts
obj.set("test.server.deps.external", true);
obj.set("test.server.deps.inline", false);
```

결과:

```ts
{
  test: {
    server: {
      deps: {
        external: true,
        inline: false,
      },
    },
  },
}
```

`ObjectEditor.takeEntries(path)`도 추가했다. `entries(path)` 성공 시 동일 path를 제거하고, 실패는 기존 `ValueResult` 실패 정책을 그대로 따른다.

`querySource(source, { filePath, language })`를 추가했다. parser와 기존 matcher를 재사용하며 edit session 없이 `find().where().some/count/forEach`를 실행한다.

Program-level helper는 edit context에 `file`로 제공한다.

```ts
file.insertAfterImports(stmt`const value = ${identifier(local)};`);
const local = file.pickLocalName("utils", {
  fallbacks: ["browserUtils", "vitestBrowserUtils"],
});
```

`insertAfterImports()`는 shebang, directive, import block 뒤에 삽입하고 같은 boundary의 여러 insertion을 하나의 source command로 병합한다. `pickLocalName()`은 import local binding과 top-level binding을 피하고 fallback, numeric suffix 순으로 이름을 고른다.

Import binding query는 기존 flat helper를 유지하면서 query 중심 API를 추가했다.

```ts
const binding = imports().findNamed("SpyInstance", "vitest", { typeOnly: true }).valueOrSkip();

binding.renameImported("MockInstance");
for (const reference of binding.references()) {
  reference.replaceName("MockInstance");
}
```

alias가 없는 named import는 imported rename 시 local import name도 함께 갱신한다. alias가 있으면 local alias와 references는 유지된다.

`arrayElements().replaceAll()`은 같은 editor에서 앞선 `set/remove/append`와 겹치는 patch를 만들지 않고 최종 element state를 한 번의 source command로 갱신한다.

## 검증

실행한 검증:

```txt
corepack pnpm --filter comorph test -- object-advanced.test.ts
corepack pnpm --filter @comorph/domain-js test
corepack pnpm --filter @comorph/patch test
corepack pnpm typecheck
corepack pnpm test:types
corepack pnpm test
corepack pnpm --filter comorph test -- query-source.test.ts program-domain.test.ts import-domain.test.ts array-domain.test.ts
```

모두 통과했다.

## 남은 범위

이번 변경에서도 의도적으로 제외한 항목:

```txt
- Comment API
- Text transform API
- merge()
- full Program builder API
- full cross-file symbol rename
- broad default/namespace ImportManager query helpers
```

P6 references는 현재 단일 파일의 local identifier reference rename을 대상으로 한다. cross-file rename과 완전한 scope graph 공개는 이번 최소 개선 범위 밖이다.
