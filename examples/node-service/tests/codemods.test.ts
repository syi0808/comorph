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

testCodemod(middlewareSignature, {
  name: "rewrites only references bound to the middleware callback",
  fileName: "src/middleware.ts",
  input: `
    const next = () => "outside";
    export function legacyMiddleware(req, res, done) {
      schedule(done);
      done();
    }
    next();
  `,
  output: `
    const next = () => "outside";
    export function requestContextMiddleware(req, res, context) {
      context.startedAt = Date.now();

      schedule(context.next);
      context.next();
    }
    next();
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

testCodemod(loggerApi, {
  name: "supports aliased logger imports, repeated calls, and extra arguments",
  fileName: "src/logger.ts",
  input: `
    import { legacyLog as write } from "@acme/logger-v1";
    write();
    write("request", { path: "/" }, trace);
  `,
  output: `
    import { logEvent } from "@acme/logger-v2";

    logEvent("unknown", null);
    logEvent("request", { path: "/" }, trace);
  `,
  assert: assertions,
});

testCodemod(loggerApi, {
  name: "does not migrate a shadowed logger binding",
  fileName: "src/logger.ts",
  input: `
    import { legacyLog } from "@acme/logger-v1";
    function local(legacyLog) {
      legacyLog("local");
    }
  `,
  unchanged: true,
  assert: assertions,
});
