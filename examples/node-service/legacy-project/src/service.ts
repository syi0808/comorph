import { legacyLog as writeLog } from "@acme/logger-v1";

export function legacyMiddleware(request, response, done) {
  writeLog("request", { path: request.path }, request.trace);
  schedule(done);
  done();
}

writeLog();
export { legacyLog } from "@acme/logger-v1";
