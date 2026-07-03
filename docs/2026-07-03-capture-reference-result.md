# `capture.reference()` 구현 결과

기준 문서: [`2026-07-03-10:51-capture-reference.md`](./2026-07-03-10:51-capture-reference.md)

## 완료 범위

| 요구사항             | 구현 및 검증                                                                                                                                                                            |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 타입 모델            | `ReferenceCapture`, `BindingReference`, `ImportBinding`, reference kind/options/position 타입을 추가했다.                                                                               |
| Pattern API          | `capture.reference(name, options?)`와 `"reference"` capture type을 추가했다. 기존 capture map 추론을 통해 `where()`와 `edit()`에서 `ReferenceCapture`로 추론된다.                       |
| 안전한 where context | 임의 key를 `any`로 제공하던 `SemanticContext`를 제거했다. 명시적 capture와 `symbols.reference(s)` escape hatch만 노출한다.                                                              |
| 이름 및 위치 매칭    | JS shorthand의 `expectedName = capture name` 정책과 명시적 `expectedName`, kind 배열을 지원한다. identifier, member, call callee, import/export specifier 위치를 판별한다.              |
| Import semantics     | named/aliased/default/namespace import를 구분하고 `importedFrom`, `importedAsDefaultFrom`, `importedAsNamespaceFrom`을 구현했다.                                                        |
| Binding semantics    | import/const/let/var/function/class/parameter/global binding, declaration, references, local/global/shadowed 상태를 제공한다. `var`는 block이 아니라 function/program scope로 처리한다. |
| Runtime/edit 연동    | reference capture도 node span/raw/replace 계약을 가지며 edit context에 포함된다.                                                                                                        |
| 배포 API             | `comorph` facade에서 reference 관련 public type을 export한다. dist smoke test가 실제 빌드 산출물의 reference capture와 semantic guard를 실행한다.                                       |

## 추가한 주요 테스트

- Pattern descriptor, 옵션 보존, duplicate capture name
- `PatternCaptures` 및 `where()`/`edit()` 타입 추론
- 암묵적 literal identifier context 접근의 compile error
- shorthand name 일치와 `expectedName`/`kind` 필터
- alias-friendly call callee 매칭
- standalone identifier, member, import/export specifier 위치
- named alias/default/namespace import 판별
- local binding과 import shadowing
- parameter/global/function-scoped `var` 판별
- binding declaration 및 reference 목록
- `symbols.reference()` escape hatch
- public facade E2E 및 dist 산출물 smoke test

## 검증 결과

2026-07-03 실행 결과:

```text
corepack pnpm lint
PASS

corepack pnpm check
PASS
  typecheck: PASS
  type contract tests: PASS
  coverage tests: 15 files, 85 tests PASS
  coverage: statements 87.07%, branches 76.94%,
            functions 93.00%, lines 91.05%
  build: 11 tasks PASS
  dist smoke test: PASS
```

`test:dist`는 루트에 존재하지 않는 `node_modules/comorph`를 해석하던 기존 경로를 빌드 산출물의 명시적 상대 경로로 변경했다. 따라서 smoke test는 workspace link 유무와 무관하게 방금 생성한 `packages/comorph/dist`를 검증한다.

## 유지한 비목표

기준 문서의 non-goal인 TypeScript checker 기반 resolution, cross-file import tracing, namespace member semantic resolution, destructuring data-flow, arbitrary expression callee resolution, rename refactor는 추가하지 않았다.
