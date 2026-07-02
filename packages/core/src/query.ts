import type {
  CaptureMap,
  DiagnosticInput,
  Pattern,
  PatternCaptures
} from "@comorph/types";
import type { TransformRegistry } from "./registry.js";

export interface SourceQueryRoot {
  use(policy: unknown): SourceQueryRoot;
  find<P extends Pattern>(
    pattern: P,
  ): MatchedQuery<PatternCaptures<P>>;
}

export type WhereContext<Captures extends CaptureMap> =
  Captures & SemanticContext;
export type EditContext<Captures extends CaptureMap> =
  Captures & EditControlContext;

export interface SemanticContext {
  [symbolName: string]: any;
}

export interface EditControlContext {
  skip(reason: DiagnosticInput | unknown): never;
  review(reason: DiagnosticInput | unknown): never;
  fail(reason: DiagnosticInput | Error | unknown): never;
  diagnostic(input: DiagnosticInput): void;
}

export interface MatchedQuery<Captures extends CaptureMap> {
  where(
    predicate: (context: WhereContext<Captures>) => boolean,
  ): MatchedQuery<Captures>;
  edit(transform: (context: EditContext<Captures>) => void): void;
}

export function createSourceQueryRoot(
  registry: TransformRegistry,
  acceptsPath: (path: string) => boolean,
  policy?: unknown,
): SourceQueryRoot {
  return {
    use(nextPolicy) {
      return createSourceQueryRoot(registry, acceptsPath, nextPolicy);
    },

    find(pattern) {
      const predicates: ((context: any) => boolean)[] = [];

      const query: MatchedQuery<any> = {
        where(predicate) {
          predicates.push(predicate);
          return query;
        },

        edit(transform) {
          registry.addTransform({
            pattern,
            ...(policy === undefined ? {} : { policy }),
            predicates,
            transform,
            acceptsPath
          });
        }
      };

      return query;
    }
  };
}
