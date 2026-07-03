# Comorph DX 개선 결과

## 결과

설계서의 MVP를 공개 API, 런타임, example에 반영했다. 대표 codemod의 작성 흐름은
이제 다음 세 단계로 읽힌다.

```txt
find: template으로 코드 모양을 찾는다.
where: import와 binding 조건을 확인한다.
edit: capture 또는 target에 수정 의도를 적용한다.
```

## 구현한 API

### Capture와 edit

- `capture.callee`, `capture.jsxTag`
- `capture.memberObject`, `capture.memberProperty`
- `capture.importSpecifier`, `capture.exportSpecifier`
- `ReferenceCapture.replaceName`
- `ReferenceCapture.replaceImport`
- `ArgumentListCapture.set`, `replace`, `setDefault`, `append`, `remove`, `rest`
- `EditContext.target`

`replaceName`은 현재 capture만 바꾼다. 기존 `rename`은 binding 전체 rename 동작을 유지한다.
두 이름의 차이를 API 동작으로 분리했다.

`replaceImport`는 default, named, namespace import를 다시 만들 수 있다. import 선언에
specifier가 여러 개 있으면 대상만 새 source로 옮기고 나머지는 원래 source에 남긴다.
`preserveLocalName`을 사용하면 JSX component alias도 그대로 유지된다.

### Pattern과 domain

- `jsx.element` opening pattern
- `object(...).move`
- `object(...).movePaths`

`jsx.element`는 `<Button />`과 `<Button>...</Button>`의 opening element만 비교한다.
children의 모양은 match 조건에 포함하지 않는다.

object 이동 뒤 상위 path를 제거할 때는 하위 제거 command를 중복 적용하지 않는다. 이
처리로 여러 nested property를 평탄화해도 patch overlap이 발생하지 않는다.

## Example 변경

- node-service의 logger migration에서 parent traversal과 call 재조립을 제거했다.
- react-design-system의 Button migration에서 JSX pattern 두 개를 하나로 합쳤다.
- config-modernization에서 수동 get/set 조합을 `movePaths`로 바꿨다.
- 세 example 모두 reference에서 import를 직접 교체한다.

정적 example API inventory에도 새 API를 추가했다. 현재 합산 coverage는
`132/132 (100.00%)`다.

## 테스트

새 테스트는 다음 동작을 검증한다.

- capture sugar가 올바른 structural position hint를 만든다.
- argument list의 전체 편집 계약과 missing result를 확인한다.
- 연속 `setDefault` 호출이 겹치지 않는 하나의 편집으로 반영된다.
- import origin guard 뒤 이름과 source를 함께 교체한다.
- JSX opening pattern이 self-closing과 child-bearing element를 모두 찾는다.
- `target`이 최상위 match를 가리킨다.
- nested object path 이동이 안전한 patch로 만들어진다.
- 공개 타입에서 새 context와 capture 메서드가 추론된다.

최종 `corepack pnpm check` 결과:

```txt
typecheck: passed
public type tests: passed
tests: 206 passed
coverage: statements 86.52%, branches 76.66%, functions 91.59%, lines 90.39%
example API coverage: 132/132 (100.00%)
build: 12 tasks passed
distribution smoke test: passed
```

## 알려진 경계

- `replaceName`은 symbol 전체 rename이 아니다.
- `replaceImport`는 현재 파일의 정적 import binding을 대상으로 한다.
- opening JSX pattern은 children을 capture하거나 수정하지 않는다.
- argument list를 수정할 때 argument 사이의 formatting은 `, `로 정규화된다. 주석이
  포함된 범위는 기존 comment-sensitive patch 정책에 따라 적용되지 않는다.
