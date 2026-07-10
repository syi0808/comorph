# Comorph 실제 Migration Blocker 개선 결과

## 구현 범위

`2026-07-10-13:12-next-plan.md`의 capability 중 기존 구현에 남아 있던 실제 blocker를 완료했다.

```txt
- object command의 same-path final-state 정규화
- 연속/분리 object removal의 안정적인 단일 subtree patch
- 제거 대상 range 단위 comment-sensitive 판정
- default/namespace/named ImportBindingHandle 통합
- binding remove와 empty declaration cleanup
- source 단위 import declaration 제거
- read-only scanner용 ObjectPropertyCapture.staticPath()
```

계획의 parent auto-creation, entries/takeEntries, builder ordered form, `querySource`, program-level
insertion/name picking, array `replaceAll`은 이미 구현되어 있었으며 기존 회귀 및 전체 검증으로
호환성을 확인했다.

## Object final-state planner

같은 path에 대한 command 순서를 최종 상태로 정규화한다.

```txt
set -> remove: 원래 property가 있었다면 removal만 남김
remove -> set: removal을 취소하고 replacement만 남김
parent remove + child remove: parent removal만 남김
```

같은 object에서 여러 property를 제거할 때 removed run을 계산하고 원본 subtree text에서 해당
구간만 삭제한다. 따라서 연속 coverage option 제거와 분리된 removal이 delimiter overlap 없이
하나의 subtree patch로 합쳐진다. comment-sensitive 판정은 최종 subtree 전체가 아니라 실제
삭제 구간에만 적용되므로, 유지되는 sibling의 주석은 보존되고 자동 edit을 막지 않는다.

## Import binding handle

`ImportManager`는 세 binding shape를 같은 handle contract로 조회한다.

```ts
imports().findNamed("page", source);
imports().findDefault(source);
imports().findNamespace(source);
```

handle은 `kind()`, `imported()`, `local()`, `source()`, `typeOnly()`, `remove()`,
`moveToSource()`, `references()`를 제공한다. `renameImported()`는 named binding에만 적용된다.
마지막 binding 제거 시 declaration은 비워지지 않고 제거된다.

`imports().removeDeclaration(source)`는 같은 source의 모든 declaration과 side-effect import를
제거한다. declaration 내부 또는 같은 줄 trailing comment가 있으면 전체 transaction을 review로
돌리고 source는 유지한다.

## Read-only static path

`ObjectPropertyCapture.staticPath()`를 facade type과 runtime capture에 추가했다.

```txt
static object chain: { kind: "value", value: "test.deps.external" }
computed key / spread / object chain 밖: { kind: "unknown" }
duplicate key: { kind: "ambiguous" }
```

동일 contract는 `querySource()` scanner capture와 `ObjectEditor.entries()`가 반환하는 property
capture에 모두 적용된다.

## 안전 정책

```txt
- ambiguous/unknown static path는 추측하지 않는다.
- comment-sensitive import declaration은 변경하지 않는다.
- 삭제 대상 안의 comment는 review로 처리한다.
- 유지되는 sibling comment는 object removal patch에 보존한다.
- 최종 object edit은 subtree patch 하나로 합쳐 overlap을 방지한다.
```

## 검증

다음 검증을 실행했다.

```txt
corepack pnpm vitest run packages/comorph/tests/object-advanced.test.ts packages/comorph/tests/object-transform.test.ts packages/comorph/tests/import-domain.test.ts packages/comorph/tests/query-source.test.ts packages/patch/tests
corepack pnpm typecheck
corepack pnpm test:types
corepack pnpm test
corepack pnpm check
corepack pnpm lint
corepack pnpm exec oxfmt --check <changed files>
```

결과:

```txt
- focused regression: 58 tests passed (coverage 보강 후 관련 surface 53 tests passed)
- workspace tests: all packages/examples passed
- coverage: 240/240 tests, statements 85.24%, branches 75.64%
- public and runner type contracts: passed
- example API inventory: 143/144 (99.31%), gate passed
- package builds and distribution smoke: passed
- lint: passed
- changed-file formatting: passed
```

첫 `check` 실행에서 runner filesystem watcher가 2초 안에 재실행되지 않는 일회성 timing failure가
발생했다. 변경 영역 밖의 test이며 직전 non-coverage suite와 재실행한 coverage/full check에서 통과했다.

## 계획 대비 차이와 남은 경계

이번 변경은 계획 전체를 다시 구현하지 않고 이미 존재하는 P1-P3/P5-P8 capability를 유지하면서
P0의 남은 final-state/comment blocker, P4 import shape gap, P7 static path gap을 완성했다.

의도적으로 남긴 범위:

```txt
- comment/text transform API
- default/namespace binding의 renameImported
- cross-file reference rename
- public full scope graph / full Program API
- computed object path 자동 추론
- migration-specific helper와 orchestration
```

version, commit, push, publish 작업은 수행하지 않았다.
