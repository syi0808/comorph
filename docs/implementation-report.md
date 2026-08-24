# MVP 구현 결과

## 기준

구현 범위는 `architecture.md`의 19장 MVP 목록과 21장 불변식을 기준으로 잡았다. 20장의 Phase 8 JSX/import domain은 MVP 포함 목록에 없으므로 다음 범위로 남겼다. Parser는 JS, JSX, TS, TSX 문법을 읽지만 JSX/import 편집 API는 제공하지 않는다.

## 프로젝트 구성

```text
packages/
  comorph/          public facade
  types/            공통 타입과 diagnostic
  ast/              AstAdapter, ParentMap, SourceIndex
  core/             codemod 등록 및 query builder
  pattern/          pattern tag와 capture 검증
  edit/             transaction과 command buffer
  domain-js/        JavaScript/TypeScript 도메인 조회 및 편집
  engine/           matcher와 transform runner
  parser-oxc/       기본 parser backend
  patch/            command를 source patch로 변환
  test-utils/       fixture 실행 도구
tests/
  unit/
  integration/
  e2e/
```

pnpm workspace를 사용한다. tsdown은 각 package의 `dist/index.js`와 `dist/index.d.ts`를 생성한다. package export도 이 파일을 가리킨다.

## 실행 경로

1. codemod setup이 query를 registry에 등록한다.
2. OXC가 입력을 ESTree 계열 AST로 변환한다.
3. matcher가 pattern AST와 입력 AST를 비교하고 capture를 만든다.
4. `where`가 import source 같은 semantic 조건을 확인한다.
5. `edit`가 독립 session에서 command를 기록한다.
6. 실패 signal이 발생하면 session 전체를 rollback한다.
7. patch planner가 span을 `SourceIndex`로 변환하고 source patch를 만든다.
8. 겹치지 않는 patch를 뒤에서부터 적용한다.

Domain layer는 OXC node shape를 직접 읽지 않는다. object member, property key, call, import 접근은 `AstAdapter`를 통한다.

## Object migration 동작

다음 migration이 구현되어 있다.

```text
hello.world -> helloWorld
```

- `hello`에 `world`만 있으면 `hello` property 전체를 새 property로 교체한다.
- 형제 property가 있으면 `world`만 제거하고 `hello`는 남긴다.
- shorthand value는 원래 identifier를 assignment value로 사용한다.
- 뒤쪽 spread가 값을 덮을 수 있으면 수정하지 않는다.
- 새 경로가 이미 있으면 take까지 포함한 edit transaction을 rollback한다.
- span이 없거나 comment 이동 가능성이 있으면 수정하지 않고 review diagnostic을 남긴다.

## 진단

MVP에서 실제로 발생하는 주요 코드는 다음과 같다.

| 코드                        | 조건                                   |
| --------------------------- | -------------------------------------- |
| `capture.duplicate-name`    | pattern tree에서 capture 이름 중복     |
| `path.missing`              | source path 없음                       |
| `path.from-spread`          | 값이 spread에서 왔을 가능성            |
| `path.overridden-by-spread` | 뒤쪽 spread가 값을 덮을 가능성         |
| `path.dynamic`              | computed key를 정적으로 결정할 수 없음 |
| `path.ambiguous`            | 같은 key가 여러 번 선언됨              |
| `path.target-exists`        | set 대상이 이미 존재                   |
| `path.unsupported`          | 현재 resolver 범위를 벗어남            |
| `patch.missing-span`        | patch 위치를 확정할 수 없음            |
| `patch.comment-sensitive`   | comment 보존을 확신할 수 없음          |
| `engine.parse-error`        | 입력 parse 실패                        |
| `engine.internal-error`     | transform 또는 patch 실행 오류         |

## 테스트 근거

2026-07-02 기준 검증 결과:

| 검사                   | 결과                    |
| ---------------------- | ----------------------- |
| 단위 및 통합           | 13 files, 67 tests 통과 |
| E2E                    | 1 file, 2 tests 통과    |
| 전체 coverage 실행     | 14 files, 69 tests 통과 |
| statement coverage     | 88.01%                  |
| branch coverage        | 77.06%                  |
| function coverage      | 93.68%                  |
| line coverage          | 91.80%                  |
| strict typecheck       | 통과                    |
| package build          | 11 packages 통과        |
| 빌드 산출물 smoke test | 통과                    |

테스트에는 UTF-8 byte와 UTF-16 offset 변환, non-ASCII source patch, duplicate capture, nested capture, import source 조건, transaction rollback, object path의 성공/실패 분기, comma/indentation 유지, comment-sensitive 처리, parse 실패, public facade E2E가 포함된다.

Coverage gate는 line/function/statement 85%, branch 75%다.

## 다음 범위

- local const object 추적과 consumer 수 검사
- 제한된 JSX props migration
- import 추가 및 specifier 제거
- 더 정밀한 comment ownership 판정
- 파일 system 입력과 write mode를 제공하는 CLI
- Babel/SWC adapter

이 항목들은 현재 API에 안전한 동작으로 위장해 넣지 않았다. 지원하지 않는 입력은 변경하지 않고 diagnostic으로 남긴다.
