# Comorph v0 스펙 차이 분석 및 구현 기록

기준 문서: `docs/2026-07-03-11:25-v0-spec.md`

## 1. 조사 기준

스펙의 18개 절을 공개 타입, 런타임 실행 경로, parser adapter, patch
planner, 테스트로 나누어 대조했다. 기존 테스트가 통과한다는 사실은 현재 제공하는
좁은 API의 회귀가 없다는 근거로만 사용하며, 누락된 API의 구현 근거로 간주하지
않는다.

조사 시작 시 기준선은 다음과 같다.

- workspace package test: 83 tests 통과
- root E2E: 2 tests 통과
- public type test: 통과
- 전체 typecheck: 통과

## 2. 최초 차이 요약

| 스펙 범위               | 조사 시 상태  | 핵심 차이                                                                 |
| ----------------------- | ------------- | ------------------------------------------------------------------------- |
| File API                | 누락 다수     | `ts()` 하나가 모든 JS-like 확장자를 선택, glob/language selector 없음     |
| Query/Collection        | 부분 구현     | pattern `find`만 존재, `GuardResult/findNode/findAll/collection` 없음     |
| Pattern/Capture/Matcher | 부분 구현     | tag 4개, typed/list capture와 실제 optional/many semantics 없음           |
| Typed node/Builder      | 대부분 누락   | capture의 `raw/span/replaceWith` 외 node method와 builder 없음            |
| Domain                  | Object만 구현 | import, JSX, function, call args, array domain 없음                       |
| Semantic reference      | 부분 구현     | member callee, type-only import, 일부 scope가 잘못 처리됨                 |
| Patch safety            | 부분 구현     | generic comment 검사와 overlap diagnostic 없음                            |
| Language abstraction    | 부분 구현     | parse+AST 계약만 있고 통합 `LanguageAdapter` 타입 없음                    |
| JS coverage target      | 부분 구현     | rename/list/import/JSX/function/call/array/member/type-only 처리가 미완성 |

## 3. 확인된 결함

- `files.ts()`가 JS/JSX/TSX까지 선택해 이름과 동작이 일치하지 않았다.
- optional capture는 타입상 wrapper지만 런타임에서는 일반 capture를 반환하고,
  child 수를 동일하게 요구해 실제 optional이 아니었다.
- `skip/review/fail`에 전달한 diagnostic의 `severity`가 control 고유 severity를
  덮어쓸 수 있다.
- member reference에 `expectedName`을 적용할 수 없고 member call callee가
  `kind: "call-callee"`에서 제외된다.
- bigint/regexp literal은 서로 다른 값도 같은 값으로 비교될 수 있다.
- JSX element/attribute name이 generic child traversal에서 빠져 false positive가
  가능하다.
- generic node replace/remove는 comment-sensitive 검사를 거치지 않는다.
- type-only import를 value import semantic guard와 구분하지 않는다.

## 4. 구현 순서와 결과

의존 방향을 역전시키지 않도록 다음 순서로 구현한다.

1. 공개 계약과 안전성
   - File selector, exact edit severity, diagnostic namespace
   - `LanguageId`, `NodeInput`, typed node/result의 최소 공통 계약
2. 패턴과 matcher
   - capture type 제약
   - pattern tag 확장
   - optional/many list matching
   - JSX/literal/TS scalar conformance
3. typed node와 범용 edit primitive
   - node wrapper와 navigation/read method
   - replace/remove/before/after/rename
   - list insert/remove/replace command와 patch conflict/comment 검사
4. query와 collection
   - `findNode`
   - deterministic snapshot `findAll`, filter/map/first/at/bulk edit
5. builder
   - template node와 identifier/literal/object/array/call value
   - parse/reparse 및 precedence/escaping 검증
6. domain
   - import/export 및 type-only semantics
   - call args, function params/body
   - JSX props
7. 완료 감사
   - 스펙 항목별 positive/negative/unsafe test
   - typecheck, unit/integration/E2E, coverage, build, dist smoke
   - 이 문서에 구현 파일과 최종 검증 결과 기록

## 5. 테스트 전략

각 기능은 공개 사용 예제를 먼저 실패 테스트로 고정한다.

- 타입 계약: authoring callback capture 추론, 잘못된 node/domain 조합의 compile error
- matcher: 지원 node마다 positive와 구조적 negative fixture
- edit: output뿐 아니라 transaction rollback, diagnostic, comment/overlap 안전성
- domain: success, missing, dynamic/spread/duplicate/target-exists 분기
- preservation: TS/TSX, alias, trailing comma, indentation, non-ASCII range
- 배포 계약: built ESM/CJS/type export를 public facade에서 smoke test

## 6. 구현 결과

### Public authoring과 query

- `files.js/jsx/ts/tsx/jsLike/language`와 단일/복수 glob을 구현했다.
- `findNode`, `findAll`, typed `GuardResult`를 추가했다.
- collection의 deterministic traversal, `filter/map/forEach`,
  callback bulk replace, remove를 구현했다.
- `skip/review/fail`의 severity를 diagnostic input이 덮어쓰지 못하게 수정했다.

### Pattern, capture, matcher

- `decl/arrayExpr/jsx/importDecl/exportDecl`를 추가했다.
- statement/declaration/identifier/literal/params/args/elements/body/props/imports/exports,
  nested node, optional, many capture를 구현했다.
- optional 0/1, variadic 0/N, 중간 list segment와 wrapper list capture를 matcher에
  구현했다.
- JSX 이름, bigint, regexp, TS scalar 비교를 보강했다.
- member call-callee와 namespace import semantic guard를 지원한다.
- type-only import는 runtime `importedFrom()`에서 제외한다.

### Typed node, edit, builder

- 공통 node method `kind/language/span/text/parent/ancestors/children/is/as/raw`,
  `replaceWith/remove/before/after/structurallyEquals`를 구현했다.
- Identifier binding rename, Call/Member/Function/Variable/Import/Export read method와
  import mutation을 구현했다.
- pattern tag를 builder로도 사용할 수 있게 하고
  `objectValue/arrayValue/callValue/identifier/literal`을 추가했다.
- `NodeInput`은 node, captured/domain value, template, primitive literal을 받는다.

### Domain

- Object는 direct object에 더해 opt-in local const 추적과 single-consumer 검사를
  지원한다.
- Import manager는 default/named 추가, named 제거, alias와 type-only specifier
  보존, empty declaration 제거, comment-sensitive rollback을 지원한다.
- JSX props는 static string/number/boolean get/take/set/remove와 mapping,
  duplicate/dynamic/spread/target conflict 진단을 지원한다.
- JSX children, call args, function params/body/rename, array elements의
  get/take/set/append/remove를 구현했다.

### Patch와 진단

- generic node/source replacement에 comment-sensitive 검사를 적용했다.
- invalid/overlapping patch를 적용 전에 검증하고 `patch.*` diagnostic으로
  반환한다.
- edit signal, matcher, domain, patch failure는 match 단위 transaction을
  rollback한다.

## 7. 스펙에서 발견한 계약 충돌과 제한

다음 항목은 구현 누락으로 숨기지 않고 계약 문제 또는 후속 정밀화 범위로 남긴다.

1. `NodeCollection.first()/at()`는 codemod setup 시점에 동기적으로
   `AstNode | undefined`를 반환하도록 적혀 있지만, 파일 parsing과 query 실행은
   setup 이후다. 구현은 최초 호출로 snapshot 수집을 등록하고 실행 완료 후 실제
   node를 반환한다. setup 중 즉시 concrete node를 요구하는 사용법은 불가능하므로,
   장기적으로는 `first()/at()`을 collection selector나 runtime callback API로
   바꾸는 편이 명확하다.
2. `VariableDeclarationNode.kind()`는 공통 `AstNode.kind()`의 AST kind 반환 계약과
   충돌한다. 구현은 AST kind에 `kind()`를 유지하고 선언 종류는
   `declarationKind()`로 제공한다.
3. `FunctionNode`에는 `isGenerator()`가 중복 선언돼 있다.
4. `LanguageAdapter`와 하위 adapter 타입은 추가했지만 OXC backend의 matcher/scope/
   patch 구현은 아직 기존 engine과 adapter에 통합돼 있다. 별도 backend plugin
   경계로 추출하는 일은 후속 구조 개선이다.
5. comment가 포함된 수정은 안전하게 review로 보낸다. leading comment ownership을
   판정해 자동 이동하는 정밀 정책은 아직 구현하지 않았다.
6. scope guard는 import, program/block/function/catch와 일반적인 shadowing을
   다루지만 모든 ECMAScript scope construct에 대한 독립 conformance suite는
   후속 범위다.

## 8. 최종 검증

2026-07-03 최종 실행 결과:

| 검사                     | 결과                                     |
| ------------------------ | ---------------------------------------- |
| strict typecheck         | 통과                                     |
| public API type test     | 통과                                     |
| unit/integration/E2E     | 22 files, 149 tests 통과                 |
| statement coverage       | 85.30%                                   |
| branch coverage          | 75.65%                                   |
| function coverage        | 91.55%                                   |
| line coverage            | 89.27%                                   |
| package build            | 12 tasks 통과, `@comorph/domain-js` 포함 |
| built distribution smoke | 통과                                     |
| lint                     | 통과                                     |
| 변경 파일 format check   | 통과                                     |

루트 `pnpm check`는 typecheck, public type test, coverage gate, 전체 package build,
distribution smoke를 모두 통과했다. 저장소 전체 `fmt:check`는 이번 변경과 무관한
기존 52개 파일의 baseline formatting 때문에 실패하므로, 변경 및 신규 파일만
별도로 검사해 통과시켰다.
