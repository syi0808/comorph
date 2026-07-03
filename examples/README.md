# E2E examples

각 디렉터리는 다른 example의 코드에 의존하지 않는 독립적인 Comorph 개발환경이다.

| Example                                                  | Codemod 1            | Codemod 2        |
| -------------------------------------------------------- | -------------------- | ---------------- |
| [config-modernization](./config-modernization/README.md) | 중첩 config 평탄화   | plugin 인자 통합 |
| [react-design-system](./react-design-system/README.md)   | Button prop/import   | Stack layout     |
| [node-service](./node-service/README.md)                 | middleware signature | logger API       |

공통 검증:

- output parse, idempotency, internal error fixture assertion
- codebase/project dry-run과 watch 환경
- project validation 실패의 최소 repro test 자동 생성
- `comorph`, `@comorph/runner`, `@comorph/test-utils` 공개 API 사용 커버리지

전체 API 커버리지는 `corepack pnpm coverage:examples`로 확인한다. 세 example의 합산
symbol-reference 비율이 98% 미만이면 명령이 실패한다.
