# Comorph DX 개선 구현 계획

기준 문서는 `2026-07-03-20:51-improve-dx.md`다. 이번 작업은 문서의 MVP를 구현하고,
대표 example이 새 API를 실제로 사용하게 만드는 데까지를 범위로 잡는다.

## 완료 조건

다음 조건을 모두 만족해야 한다.

1. `find`에는 구조만 남고 import origin 검사는 `where`에서 수행된다.
2. call callee와 JSX tag를 짧은 capture API로 표현할 수 있다.
3. reference와 argument capture를 parent traversal 없이 직접 수정할 수 있다.
4. 전체 match를 수정할 때 `edit` context의 `target`을 사용할 수 있다.
5. self-closing JSX와 children이 있는 JSX를 하나의 opening pattern으로 찾을 수 있다.
6. object path 이동을 `move`와 `movePaths`로 표현할 수 있다.
7. node-service, react-design-system, config-modernization example이 새 API를 사용한다.
8. 런타임 테스트, 공개 타입 테스트, example API coverage가 새 API를 검증한다.

## 구현 순서

### 1. 실패하는 계약 테스트 추가

- capture sugar의 position hint 확인
- reference 이름과 import 교체 확인
- argument list의 읽기 및 편집 계약 확인
- `target`으로 전체 match 삭제 확인
- opening JSX pattern의 두 형태 매칭 확인
- object path 이동 확인
- 공개 API 타입 추론 확인

### 2. 공개 타입과 pattern 작성 API 구현

- `capture.callee`, `capture.jsxTag`
- member/import/export용 reference capture sugar
- `ReferenceCapture.replaceName`, `replaceImport`
- 편집 가능한 `ArgumentListCapture`
- `jsx.element`
- `EditContext.target`

### 3. 런타임과 patch 조합 구현

- 한 argument list에 대한 연속 편집은 하나의 source patch로 합친다.
- `replaceImport`는 alias 보존 여부를 명시적으로 처리한다.
- 여러 specifier가 있는 import에서는 대상 specifier만 새 source로 옮긴다.
- 상위 object path 제거가 하위 제거를 포함하면 중복 patch를 만들지 않는다.

### 4. example 전환

- logger migration: callee/args capture를 직접 편집한다.
- button migration: opening JSX pattern 하나로 두 JSX 형태를 처리한다.
- config migration: object path 이동과 reference import 교체를 사용한다.
- 정적 API coverage inventory에 새 메서드를 포함한다.

### 5. 검증

아래 명령을 최종 gate로 사용한다.

```sh
corepack pnpm typecheck
corepack pnpm test:types
corepack pnpm test:coverage
corepack pnpm coverage:examples
corepack pnpm build
corepack pnpm test:dist
```
