import { legacyLog } from "@acme/logger-v1";

export function legacyMiddleware(request, response, next) {
  legacyLog("request", { path: request.path });
  next();
}

export { legacyLog } from "@acme/logger-v1";
