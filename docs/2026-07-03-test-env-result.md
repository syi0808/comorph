# Comorph 테스트 환경 구현 결과

기준 문서: `docs/2026-07-03-14:30-test-env.md`

## 1. 구현 범위

설계서의 MVP 범위를 기준으로 다음 두 패키지의 테스트 환경을 구현했다.

### `@comorph/test-utils`

- `testCodemod(transform, fixture)`
- `CodemodFixture`, `CodemodAssertions`, `ExpectedDiagnostic`
- output/unchanged 및 diagnostic 검증
- `parseOutput`, `idempotent`, `noInternalError` assertion
- 사용자 parser와 `fileName` 지원
- 기존 `runFixture`, `TransformFixture` 호환

`testCodemod`는 Vitest test를 등록한다. 여러 줄 template literal은 공통 들여쓰기와 바깥쪽 빈 줄을 제거한 뒤 실행하므로 설계서 예시 형태를 그대로 사용할 수 있다.

### `@comorph/runner`

- `runCodebase`
- `runProject`
- `watchCodebase`
- `watchProject`
- `saveRepro`
- `minimizeRepro`
- 설계서의 summary/file/repro/project command 타입

`runCodebase`는 Node의 glob API로 파일을 찾고 기본적으로 dry-run한다. `write: true`일 때도 failed diagnostic이 없는 파일만 기록한다.

`runProject`의 dry-run command는 원본 프로젝트가 아니라 임시 복사본에 변환 결과를 기록한 뒤 실행한다. 따라서 typecheck/test/build가 실제 변환본을 검증하면서 원본 파일은 변경하지 않는다. `write: true`를 명시한 경우에는 실제 프로젝트에 성공한 변환을 기록하고 그 위치에서 command를 실행한다.

watch API는 codebase/project root를 감시한다. transform 파일이 root 밖에 있으면 `watch` 옵션으로 추가 경로를 전달할 수 있으며, 반환된 handle의 `initial`, `latest`, `close()`로 lifecycle을 제어한다.

## 2. Assertion과 실패 처리

| Assertion         | 검증 방법                                        | 실패 diagnostic         |
| ----------------- | ------------------------------------------------ | ----------------------- |
| `parseOutput`     | 변환 output을 parser로 다시 parse                | `assert.parse-output`   |
| `idempotent`      | output에 transform을 다시 실행하고 output 비교   | `assert.idempotent`     |
| `noInternalError` | 첫 실행과 idempotency 실행의 internal error 확인 | `assert.internal-error` |

engine은 setup 또는 parser가 예외를 던져도 실행 전체를 중단하지 않고 `engine.internal-error`로 변환한다. 파일별 match 수를 engine 결과에 추가하여 runner의 `summary.matched`가 실제 matcher 실행 결과를 사용하도록 했다.

project command는 string과 `{ name, command, cwd, timeoutMs }` 형태를 지원한다. env 전달, cwd 경계 검증, timeout 후 process group 종료, stdout/stderr 수집 결과가 `ProjectCommandResult`에 기록된다.

## 3. Repro

framework/invariant/project command 실패는 `repro.save`가 활성화된 경우 `testCodemod` fixture로 저장된다.

- SHA-256 기반의 안정적인 파일명
- 기존 repro 파일을 덮어쓰지 않음
- transform import 경로 설정 가능
- reason, diagnostic, command 정보를 `reproMetadata`로 보존
- project command는 fixture에서 재실행하지 않음

basic minimizer는 top-level statement를 단위로 사용한다. 필요한 import를 우선 유지하고, parent declaration 전체를 보존하며, 후보마다 원래 실패가 유지되는지 재검증한다. parse-output과 idempotency는 parser/transform 재실행으로 검증하고, project command 실패는 격리 프로젝트를 후보마다 다시 만든 뒤 실패 command를 재실행한다.

## 4. 테스트

추가한 핵심 검증:

- `testCodemod` happy path, unchanged/review diagnostic, 세 assertion
- 기존 `runFixture` 호환과 custom parser/fileName
- glob/ignore, dry-run/write, summary/match count
- output parse, idempotency, 첫 실행/두 번째 실행 internal error
- setup/parser 예외의 diagnostic 변환
- 임시 프로젝트에서의 command 실행과 원본 불변성
- command env/cwd/failure/timeout
- codebase 및 project watch 재실행과 close lifecycle
- framework/invariant/project/manual repro
- parse/idempotent/internal/project failure minimization
- repro metadata와 기존 파일 비덮어쓰기
- ESM/CJS build 및 distribution export smoke test
- 별도 runner public type contract

최종 검증 결과:

```txt
pnpm check

TypeScript typecheck: passed
Public type tests: passed
Vitest: 24 files, 177 tests passed
Coverage:
  statements 85.71%
  branches   75.84%
  functions  90.96%
  lines      89.77%
Build: 12 packages passed
Distribution smoke test: passed
```

`pnpm lint`도 별도로 통과했다.

## 5. 스펙 대조

| MVP 항목                                              | 상태 | 근거                                             |
| ----------------------------------------------------- | ---- | ------------------------------------------------ |
| `testCodemod`                                         | 완료 | fixture output/unchanged/diagnostic 테스트       |
| `runCodebase`                                         | 완료 | scan, assertion, summary, write, repro 테스트    |
| `runProject`                                          | 완료 | 격리 command, env/cwd/timeout/failure 테스트     |
| `watchCodebase`                                       | 완료 | source 변경 재실행 테스트                        |
| `watchProject`                                        | 완료 | 외부 transform 경로 변경 재실행 테스트           |
| `saveRepro`                                           | 완료 | 생성 파일, metadata, 비덮어쓰기 테스트           |
| `minimizeRepro`                                       | 완료 | internal/parse/idempotent/project failure 테스트 |
| arbitrary project commands                            | 완료 | string/object command 실행 테스트                |
| failure capture/fixture generation/basic minimization | 완료 | 자동 저장 및 failure-preserving 최소화 테스트    |

설계서의 MVP 제외 항목인 CLI, Vitest matcher, `defineMatrix`, approval snapshot, risk budget, web playground, full delta debugging, semantic equivalence proof는 구현 범위에 포함하지 않았다.
