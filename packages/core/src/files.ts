import { createSourceQueryRoot, type SourceQueryRoot } from "./query.js";
import type { TransformRegistry } from "./registry.js";

export interface FileSelector {
  ts(): SourceQueryRoot;
}

export function createFileSelector(registry: TransformRegistry): FileSelector {
  return {
    ts() {
      return createSourceQueryRoot(
        registry,
        (path) => /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/.test(path),
      );
    }
  };
}
