import { testCodemod } from "@comorph/test-utils";
import loggerApi from "../codemods/logger-api.js";
import middlewareSignature from "../codemods/middleware-signature.js";

const assertions = {
  parseOutput: true,
  idempotent: true,
  noInternalError: true,
} as const;

testCodemod(middlewareSignature, {
  name: "updates middleware signature and initialization",
  fileName: "src/middleware.ts",
  input: `
    export function legacyMiddleware(request, response, next) {
      next();
    }
  `,
  output: `
    export function requestContextMiddleware(request, response, context) {
      context.startedAt = Date.now();

      context.next();
    }
  `,
  assert: assertions,
});

testCodemod(loggerApi, {
  name: "updates logger calls, imports, and exports",
  fileName: "src/logger.ts",
  input: `
    import { legacyLog } from "@acme/logger-v1";
    const details = { path: "/" };
    legacyLog("request", details);
    export { legacyLog } from "@acme/logger-v1";
  `,
  output: `
    import { logEvent } from "@acme/logger-v2";

    const details = { path: "/" };
    logEvent("request", details);
    export { logEvent } from "@acme/logger-v2";
  `,
  assert: assertions,
});
