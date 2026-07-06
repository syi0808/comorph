# Semantic edit 최소 개선 구현 결과

기준 문서: `docs/2026-07-06-13:56-next-apis.md`

## 구현 범위

- P0 semantic object edit
  - 같은 transaction의 pending `set`/`take`/`remove`를 `get`과 `has`가 조회
  - 동일 객체 안의 `take + set`을 한 property replacement로 합성
  - 같은 객체에 대한 반복 삽입을 한 insertion patch로 합성
  - 부모 cleanup과 자식 재생성이 겹치는 move를 최종 leaf 기준으로 처리
- P1 object API
  - `rename(path, newKey)`
  - `entries(path?)`
- P2 property capture
  - `objectProperty` pattern
  - 자동 `property` capture와 `key`, `value`, `rename`, `setValue`, `remove`,
    `parentObject`
- P3 import API
  - `moveNamed`, `renameNamed`, `changeSource`
  - `addNamed`/`removeNamed`의 type-only 옵션
- P4 ordered object builder
  - `property`, `spread`, ordered `objectValue`
- P5 array bulk edit
  - `arrayElements().items`
  - `arrayElements().replaceAll(values)`

## 안전성 정책

- object rename은 property 위치, comment, 기존 quote style, value source를 유지한다.
- shorthand rename은 `client: web` 형태로 확장해 기존 value binding을 유지한다.
- property capture는 static key만 수정한다. computed property는 review 처리하며 spread는
  match 대상이 아니다.
- import declaration 변경과 reference symbol rename은 분리한다.
- array `replaceAll`은 element list 전체에 대해 하나의 patch만 만든다.

## 검증

추가된 테스트는 다음 동작을 직접 검증한다.

- nested `take + set`의 overlap 없는 move
- pending object state의 `get`/`has`/`take`
- entry 기반 반복 삽입과 source 제거의 병합
- rename의 comment, quote, shorthand 보존
- object entry와 property capture 편집
- type-only named import 이동, rename, source 변경
- ordered object builder의 spread 순서
- array bulk replacement
- public TypeScript API inference

검증 명령:

```sh
corepack pnpm typecheck
corepack pnpm test
corepack pnpm test:types
corepack pnpm check
```

최종 검증 결과:

- 전체 테스트: 29 files, 219 tests 통과
- coverage: statements 85.62%, branches 75.40%, functions 89.13%, lines 89.80%
- example API coverage: 143/143, 100%
- TypeScript source/public type contract: 통과
- workspace build: 12/12 tasks 통과
- distribution smoke test: 통과
- lint 및 변경 파일 format check: 통과
