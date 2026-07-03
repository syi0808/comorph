import { createSourceQueryRoot, type SourceQueryRoot } from "./query.js";
import type { TransformRegistry } from "./registry.js";

export type GlobInput = string | readonly string[];
export type LanguageId = string;

export interface FileSelector {
  js(glob?: GlobInput): SourceQueryRoot;
  jsx(glob?: GlobInput): SourceQueryRoot;
  ts(glob?: GlobInput): SourceQueryRoot;
  tsx(glob?: GlobInput): SourceQueryRoot;
  jsLike(glob?: GlobInput): SourceQueryRoot;
  language(id: LanguageId, glob?: GlobInput): SourceQueryRoot;
}

export function createFileSelector(registry: TransformRegistry): FileSelector {
  const select = (extension: RegExp, glob?: GlobInput): SourceQueryRoot =>
    createSourceQueryRoot(registry, (path) => extension.test(path) && matchesGlob(path, glob));

  return {
    js: (glob) => select(/\.(?:mjs|cjs|js)$/, glob),
    jsx: (glob) => select(/\.jsx$/, glob),
    ts: (glob) => select(/\.(?:mts|cts|ts)$/, glob),
    tsx: (glob) => select(/\.tsx$/, glob),
    jsLike: (glob) => select(/\.(?:mjs|cjs|js|jsx|mts|cts|ts|tsx)$/, glob),
    language(id, glob) {
      const normalized = id.toLowerCase();
      if (normalized === "js" || normalized === "javascript") {
        return select(/\.(?:mjs|cjs|js|jsx)$/, glob);
      }
      if (normalized === "ts" || normalized === "typescript") {
        return select(/\.(?:mts|cts|ts|tsx)$/, glob);
      }
      return select(new RegExp(`\\.${escapeRegExp(normalized)}$`), glob);
    },
  };
}

function matchesGlob(path: string, input: GlobInput | undefined): boolean {
  if (input === undefined) return true;
  const patterns = typeof input === "string" ? [input] : input;
  return patterns.some((pattern) => globToRegExp(pattern).test(path));
}

function globToRegExp(glob: string): RegExp {
  let source = "^";
  for (let index = 0; index < glob.length; index += 1) {
    const character = glob[index];
    if (character === "*") {
      if (glob[index + 1] === "*") {
        index += 1;
        if (glob[index + 1] === "/") {
          index += 1;
          source += "(?:.*/)?";
        } else {
          source += ".*";
        }
      } else {
        source += "[^/]*";
      }
    } else if (character === "?") {
      source += "[^/]";
    } else {
      source += escapeRegExp(character ?? "");
    }
  }
  return new RegExp(`${source}$`);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
