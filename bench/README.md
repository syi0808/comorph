# jscodeshift 비교

이 벤치마크는 같은 Vite 설정 마이그레이션을 jscodeshift와 comorph로 구현해 비교한다.

```ts
// before
export default defineConfig({
  hello: { name: "comorph", world: true },
});

// after
export default defineConfig({
  hello: { name: "comorph" },
  helloWorld: true,
});
```

## 구현 비교

comorph 구현은 구조 패턴으로 `vite`에서 import한 `defineConfig` 호출을 찾고, object editor로 값을 옮긴다.

```js
const transform = codemod("vite-config-migration", ({ files }) => {
  files
    .ts()
    .find(call`defineConfig(${capture.objectLike("config")})`)
    .where(({ defineConfig }) => defineConfig.importedFrom("vite"))
    .edit(({ config }) => {
      const editor = object(config);
      const world = editor.take("hello.world").valueOrSkip();
      editor.set("helloWorld", world);
    });
});
```

jscodeshift 구현은 import, call expression, object property를 차례로 탐색하고 AST를 직접 수정한다.

```js
const defineConfigNames = findImportedNames(root, "vite", "defineConfig");

root
  .find(j.CallExpression)
  .filter(({ node }) => defineConfigNames.has(node.callee.name))
  .forEach(({ node }) => {
    const config = node.arguments[0];
    const hello = findProperty(config.properties, "hello");
    const world = takeProperty(hello.value.properties, "world");
    config.properties.push(j.property("init", j.identifier("helloWorld"), world.value));
  });
```

실행 가능한 전체 코드는 [comorph.mjs](./transforms/comorph.mjs)와 [jscodeshift.cjs](./transforms/jscodeshift.cjs)에 있다. 두 구현 모두 다음 조건을 지킨다.

- `vite`에서 가져온 `defineConfig`만 변경한다.
- `hello.world` 값을 그대로 `helloWorld`로 옮긴다.
- `hello`가 비면 해당 property도 제거한다.
- 기존 `helloWorld`가 있거나 대상 구조가 다르면 변경하지 않는다.

comorph는 원본 문자열에 필요한 patch만 적용한다. jscodeshift는 recast로 전체 AST를 출력한다.

## 벤치마크

```bash
corepack pnpm bench
```

기본 실행은 1개와 100개 파일 묶음을 각각 측정한다. 각 측정에는 파싱, 탐색, 수정, 코드 출력이 포함되며 파일 생성과 결과 검증은 측정 전에 끝난다. jscodeshift CLI의 worker 시작 및 파일 I/O는 포함하지 않는다.

측정은 Vitest의 `bench` API를 사용한다. 벤치마크 코드는 [codemod.bench.mjs](./codemod.bench.mjs), 설정은 [vitest.config.ts](./vitest.config.ts)에 있다.

파일 수는 환경 변수로 바꿀 수 있다.

```bash
BENCH_FILES=10,500 corepack pnpm bench
```

2026-07-02에 Apple M2 Pro, Node.js 24.5.0에서 측정한 평균값은 다음과 같다.

| 입력      |   comorph | jscodeshift |           비교 |
| --------- | --------: | ----------: | -------------: |
| 1 file    | 170.50 µs |   343.30 µs | comorph 2.01배 |
| 100 files |  16.69 ms |    33.00 ms | comorph 1.98배 |

결과는 머신 상태와 Node.js 버전에 영향을 받는다. 비교할 때는 같은 머신에서 다른 작업을 멈추고 여러 번 실행해 중앙값을 확인해야 한다.
