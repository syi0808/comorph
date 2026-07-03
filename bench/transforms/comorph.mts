import { call, capture, codemod, object } from "comorph";

export const transform = codemod("vite-config-migration", ({ files }) => {
  files
    .ts()
    .find(call`${capture.reference("defineConfig")}(${capture.objectLike("config")})`)
    .where(({ defineConfig }) => defineConfig.importedFrom("vite"))
    .edit(({ config }) => {
      const editor = object(config);
      const world = editor.take("hello.world").valueOrSkip();
      editor.set("helloWorld", world);
    });
});
