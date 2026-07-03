import { watch } from "node:fs";
import { resolve, sep } from "node:path";
import type { FSWatcher } from "node:fs";
import { runCodebase } from "./run-codebase.js";
import { runProject } from "./run-project.js";
import type {
  RunCodebaseResult,
  RunProjectResult,
  WatchCodebaseOptions,
  WatchHandle,
  WatchProjectOptions,
} from "./types.js";

export async function watchCodebase(
  options: WatchCodebaseOptions,
): Promise<WatchHandle<RunCodebaseResult>> {
  return startWatch(options, () => runCodebase(options));
}

export async function watchProject(
  options: WatchProjectOptions,
): Promise<WatchHandle<RunProjectResult>> {
  return startWatch(options, () => runProject(options));
}

async function startWatch<Result>(
  options: {
    root: string;
    watch?: string | readonly string[];
    debounceMs?: number;
    onResult?: (result: Result) => void | Promise<void>;
    onError?: (error: unknown) => void;
  },
  execute: () => Promise<Result>,
): Promise<WatchHandle<Result>> {
  const initial = (await execute()) as Result;
  await options.onResult?.(initial);
  let latest: Result = initial;
  let closed = false;
  let timer: NodeJS.Timeout | undefined;
  let active: Promise<void> | undefined;
  const watchers: FSWatcher[] = [];
  const rerun = () => {
    if (closed) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      active = execute()
        .then(async (result) => {
          latest = result as Result;
          await options.onResult?.(result);
        })
        .catch((error: unknown) => {
          options.onError?.(error);
        })
        .finally(() => {
          active = undefined;
        });
    }, options.debounceMs ?? 75);
  };

  const root = resolve(options.root);
  watchers.push(
    watch(root, { recursive: true }, (_event, fileName) => {
      if (fileName === null) {
        rerun();
        return;
      }
      const relativePath = String(fileName).split(sep).join("/");
      const segments = relativePath.split("/");
      if (segments.includes("node_modules") || segments.includes(".git")) {
        return;
      }
      rerun();
    }),
  );
  for (const path of toArray(options.watch)) {
    watchers.push(watch(resolve(path), { recursive: false }, rerun));
  }
  for (const watcher of watchers) {
    watcher.on("error", (error) => options.onError?.(error));
  }

  return {
    initial,
    get latest() {
      return latest;
    },
    async close() {
      closed = true;
      if (timer !== undefined) clearTimeout(timer);
      for (const watcher of watchers) watcher.close();
      await active;
    },
  };
}

function toArray(value: string | readonly string[] | undefined): string[] {
  if (value === undefined) return [];
  return typeof value === "string" ? [value] : [...value];
}
