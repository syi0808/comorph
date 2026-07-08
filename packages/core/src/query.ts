import type {
  CaptureMap,
  DiagnosticInput,
  NodeCapture,
  NodeInput,
  NodeKind,
  Pattern,
  PatternCaptures,
  SymbolContext,
} from "@comorph/types";
import type { TransformRegistry } from "./registry.js";

export interface SourceQueryRoot {
  use(policy: unknown): SourceQueryRoot;
  find<P extends Pattern>(pattern: P): MatchedQuery<PatternCaptures<P>>;
  findNode(selector: NodeSelector): MatchedQuery<{ node: NodeCapture }>;
  findAll(selector: NodeSelector): NodeCollection;
}

export interface NodeSelector {
  kind: NodeKind;
}

export interface NodeCollection<T extends NodeCapture = NodeCapture> {
  filter(predicate: (node: T) => boolean): NodeCollection<T>;
  map<U extends NodeCapture>(mapper: (node: T) => U): NodeCollection<U>;
  forEach(callback: (node: T) => void): void;
  first(): T | undefined;
  at(index: number): T | undefined;
  replaceWith(value: NodeInput | ((node: T) => NodeInput)): void;
  remove(): void;
}

export type GuardResult =
  | { kind: "pass" }
  | { kind: "skip"; reason?: DiagnosticInput }
  | { kind: "review"; reason: DiagnosticInput };

export type WhereContext<Captures extends CaptureMap> = Captures & { symbols: SymbolContext };
export type EditContext<Captures extends CaptureMap> = Captures &
  EditControlContext & { file: FileEditApi; target: NodeCapture };

export interface EditControlContext {
  skip(reason: DiagnosticInput | unknown): never;
  review(reason: DiagnosticInput | unknown): never;
  fail(reason: DiagnosticInput | Error | unknown): never;
  diagnostic(input: DiagnosticInput): void;
}

export interface PickLocalNameOptions {
  fallbacks?: readonly string[];
}

export interface FileEditApi {
  insertAfterImports(value: NodeInput): void;
  pickLocalName(preferred: string, options?: PickLocalNameOptions): string;
}

export interface MatchedQuery<Captures extends CaptureMap> {
  where(
    predicate: (context: WhereContext<Captures>) => boolean | GuardResult,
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
      return createMatchedQuery(registry, acceptsPath, policy, { pattern });
    },

    findNode(selector) {
      return createMatchedQuery(registry, acceptsPath, policy, { selector });
    },

    findAll(selector) {
      return createNodeCollection(registry, acceptsPath, policy, selector, []);
    },
  };
}

type CollectionOperation =
  | { kind: "filter"; predicate: (node: NodeCapture) => boolean }
  | { kind: "map"; mapper: (node: NodeCapture) => NodeCapture };

function createNodeCollection<T extends NodeCapture>(
  registry: TransformRegistry,
  acceptsPath: (path: string) => boolean,
  policy: unknown,
  selector: NodeSelector,
  operations: readonly CollectionOperation[],
): NodeCollection<T> {
  const append = (operation: CollectionOperation): NodeCollection<any> =>
    createNodeCollection(registry, acceptsPath, policy, selector, [...operations, operation]);

  const forEach = (callback: (node: T) => void): void => {
    createMatchedQuery(registry, acceptsPath, policy, { selector }).edit(({ node }) => {
      let current = node;
      for (const operation of operations) {
        if (operation.kind === "filter") {
          if (!operation.predicate(current)) return;
        } else {
          current = operation.mapper(current);
        }
      }
      callback(current as T);
    });
  };
  const snapshot: T[] = [];
  let snapshotRegistered = false;

  const ensureSnapshot = (): void => {
    if (snapshotRegistered) return;
    snapshotRegistered = true;
    forEach((node) => snapshot.push(node));
  };

  return {
    filter(predicate) {
      return append({
        kind: "filter",
        predicate: predicate as (node: NodeCapture) => boolean,
      }) as NodeCollection<T>;
    },
    map(mapper) {
      return append({
        kind: "map",
        mapper: mapper as unknown as (node: NodeCapture) => NodeCapture,
      }) as NodeCollection<any>;
    },
    forEach,
    first() {
      ensureSnapshot();
      return snapshot[0];
    },
    at(index) {
      ensureSnapshot();
      return snapshot.at(index);
    },
    replaceWith(value) {
      forEach((node) => node.replaceWith(typeof value === "function" ? value(node) : value));
    },
    remove() {
      forEach((node) => node.remove());
    },
  };
}

function createMatchedQuery(
  registry: TransformRegistry,
  acceptsPath: (path: string) => boolean,
  policy: unknown,
  source: { pattern: Pattern; selector?: never } | { selector: NodeSelector; pattern?: never },
): MatchedQuery<any> {
  const predicates: ((context: any) => boolean | GuardResult)[] = [];

  const query: MatchedQuery<any> = {
    where(predicate) {
      predicates.push(predicate);
      return query;
    },

    edit(transform) {
      registry.addTransform({
        ...source,
        ...(policy === undefined ? {} : { policy }),
        predicates,
        transform,
        acceptsPath,
      });
    },
  };
  return query;
}
