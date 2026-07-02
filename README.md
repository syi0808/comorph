# comorph

`comorph`는 code-first codemod 프레임워크다. 구조 패턴으로 코드를 찾고, typed domain object로 수정 의도를 기록한 뒤, 원본 소스에 최소 patch를 적용한다.

현재 구현은 [architecture.md](./architecture.md)의 MVP 범위를 대상으로 한다.

## 빠른 시작

```bash
corepack pnpm install
corepack pnpm check
```

Node.js 22.18 이상과 pnpm 9.4가 필요하다.

```ts
import {
  call,
  capture,
  codemod,
  createOxcParser,
  object,
  runTransform,
} from "comorph";

const transform = codemod("vite-config-migration", ({ files }) => {
  files
    .ts()
    .find(call`defineConfig(${capture.objectLike("config")})`)
    .where(({ defineConfig }) => defineConfig.importedFrom("vite"))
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

- `capture()`, `capture.objectLike()`, `capture.node()`
- ``call`` 및 ``objectExpr`` 구조 패턴
- pattern tree 전체의 capture 이름 중복 검사
- `codemod()`, `files.ts()`, `find()`, `where()`, `edit()`
- OXC 기반 JS, JSX, TS, TSX parsing
- parser 독립 `AstAdapter`, `ParentMap`, `Span`, `SourceIndex`, `PatchRange`
- edit callback 단위 transaction과 command buffer
- `object().get/take/set/remove/has`
- direct nested object path와 shorthand/static key 처리
- property 제거, 추가, 빈 부모 정리
- spread, target conflict, missing span, comment-sensitive 진단

다른 파일의 object 추적, function return 추적, spread flattening, JSX/import migration은 MVP 밖이다.

## 명령

| 명령 | 역할 |
| --- | --- |
| `pnpm bench` | [jscodeshift 비교 벤치마크](./bench/README.md) |
| `pnpm typecheck` | strict TypeScript 검사 |
| `pnpm test` | 단위 및 통합 테스트 |
| `pnpm test:e2e` | public API E2E 테스트 |
| `pnpm test:dist` | 빌드된 package export smoke test |
| `pnpm test:types` | public API 타입 추론 및 오류 계약 검사 |
| `pnpm test:coverage` | 전체 테스트와 coverage gate |
| `pnpm build` | 각 package의 ESM과 `.d.ts` 생성 |
| `pnpm check` | typecheck, coverage, build, dist smoke 순차 실행 |

상세 구현 결과와 남은 범위는 [docs/implementation-report.md](./docs/implementation-report.md)에 정리되어 있다.
