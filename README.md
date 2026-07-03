# comorph

`comorph`는 code-first codemod 프레임워크다. 구조 패턴으로 코드를 찾고, typed domain object로 수정 의도를 기록한 뒤, 원본 소스에 최소 patch를 적용한다.

현재 구현은 [Comorph v0 스펙](./docs/2026-07-03-11:25-v0-spec.md)을
기준으로 한다.

## 빠른 시작

```bash
corepack pnpm install
corepack pnpm check
```

Node.js 22.18 이상과 pnpm 9.4가 필요하다.

```ts
import { call, capture, codemod, createOxcParser, object, runTransform } from "comorph";

const transform = codemod("vite-config-migration", ({ files }) => {
  files
    .jsLike()
    .find(call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`)
    .where(({ defineConfig }) => defineConfig.importedFrom("vite", "defineConfig"))
    .edit(({ config }) => {
      const cfg = object(config);
      const world = cfg.take("hello.world").valueOrSkip();
      cfg.set("helloWorld", world);
    });
});

const result = await runTransform({
  transform,
  parser: createOxcParser(),
  files: [
    {
      path: "vite.config.ts",
      source: `
        import { defineConfig } from "vite";
        export default defineConfig({
          hello: { world: true },
        });
      `,
    },
  ],
});
```

`result.files`에는 입력과 출력, 변경 여부가 담긴다. 안전하게 수정할 수 없는 경우 원본은 유지되고 `result.diagnostics`에 이유가 기록된다.

## 구현된 범위

- `js/jsx/ts/tsx/jsLike/language` file selector와 glob
- pattern 검색, kind 검색, collection filter/map/bulk edit
- 전체 v0 pattern tag와 typed/optional/list capture
- import binding, alias, namespace, shadowing을 고려한 semantic guard
- typed node 탐색·교체·삽입·삭제와 JS node read method
- expression/statement/declaration 및 object/array/call builder
- object, import, JSX props/children, call args, function, array domain
- edit callback 단위 transaction과 command buffer
- comment-sensitive, missing span, overlapping patch 진단

## E2E examples

[`examples`](./examples/README.md)에는 실제 consumer 프로젝트 형태의 migration example이
세 개 있다. 각 example은 레거시 코드, codemod 두 개, fixture, project runner와 자동
repro 생성 환경을 포함한다.

```bash
corepack pnpm test:examples
corepack pnpm coverage:examples
```

구체적인 스펙 대조와 검증 결과는
[v0 스펙 차이 분석 및 구현 기록](./docs/2026-07-03-v0-spec-gap-implementation.md)에
정리되어 있다.

## 명령

| 명령                 | 역할                                             |
| -------------------- | ------------------------------------------------ |
| `pnpm bench`         | [jscodeshift 비교 벤치마크](./bench/README.md)   |
| `pnpm typecheck`     | strict TypeScript 검사                           |
| `pnpm test`          | 단위 및 통합 테스트                              |
| `pnpm test:e2e`      | public API E2E 테스트                            |
| `pnpm test:dist`     | 빌드된 package export smoke test                 |
| `pnpm test:types`    | public API 타입 추론 및 오류 계약 검사           |
| `pnpm test:coverage` | 전체 테스트와 coverage gate                      |
| `pnpm build`         | 각 package의 ESM과 `.d.ts` 생성                  |
| `pnpm check`         | typecheck, coverage, build, dist smoke 순차 실행 |

초기 MVP 결과는 [docs/implementation-report.md](./docs/implementation-report.md)에
보존되어 있다.
