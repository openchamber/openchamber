import { cleanup, effect, host, platform, signal, untracked } from "nsh";
import type { Modifiers } from "nsh";
import { Transcript as NativeTranscript } from "openchamber-native";
import { z } from "zod";

import { directoryKeyOn, locationOf } from "@/lib/locations/location";
import { isFilePathWithinDirectory, normalizeFilePath } from "@/lib/path-utils";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { useUIStore } from "@/stores/useUIStore";

import { captureRuntimeInstance } from "../state/runtime-switch";
import { createMarkdownFileReferences } from "../ui/markdown-file-references";
import type { MarkdownFileReaders } from "../ui/markdown-renderer-impl";

// packages/ui components/chat/fileReferenceStat.ts (checkFileReference, findUniqueFileByName) and
// markdownFileReferences.ts (useOpenMarkdownFile), for the transcript's text: the module itself is not a
// proven shared module, so its two reads are repeated here over the shared runtimeFetch.

const CACHE_MAX = 1000;
const NAME_CACHE_MAX = 200;
const CONCURRENCY = 4;

type Existence = "exists" | "missing" | "failed";

const statReply = z.object({ exists: z.boolean().optional() });
const namesReply = z.object({ paths: z.array(z.string()) });

const checks = new Map<string, Promise<Existence>>();
const names = new Map<string, Promise<string | null>>();
const waiting: Array<() => void> = [];
let active = 0;
let cacheRuntime: (() => boolean) | undefined;

const currentCacheRuntime = (): (() => boolean) => {
  if (!cacheRuntime?.()) {
    checks.clear();
    names.clear();
    cacheRuntime = captureRuntimeInstance();
  }
  return cacheRuntime;
};

const remember = <T>(cache: Map<string, T>, max: number, key: string, value: T) => {
  while (cache.size >= max) {
    const oldest = cache.keys().next();
    if (oldest.done) break;
    cache.delete(oldest.value);
  }
  cache.set(key, value);
};

const limited = <T>(run: () => Promise<T>): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const start = () => {
      active += 1;
      run().then(resolve, reject).finally(() => {
        active -= 1;
        waiting.shift()?.();
      });
    };
    if (active < CONCURRENCY) start();
    else waiting.push(start);
  });

const stat = async (path: string, directory: string): Promise<Existence> => {
  const params = new URLSearchParams({ path: normalizeFilePath(path, { preserveWhitespace: true }), optional: "true" });
  if (!isFilePathWithinDirectory(path, directory)) params.set("allowOutsideWorkspace", "true");
  try {
    const response = await runtimeFetch(`/api/fs/stat?${params.toString()}`, {
      method: "GET",
      cache: "no-store",
      headers: { "x-opencode-directory": directory },
    });
    if (!response.ok) return "failed";
    const parsed = statReply.safeParse(await response.json().catch(() => null));
    if (!parsed.success) return "failed";
    return parsed.data.exists === false ? "missing" : "exists";
  } catch {
    return "failed";
  }
};

const checkFile = (path: string, directory: string): Promise<Existence> => {
  const sameRuntime = currentCacheRuntime();
  const key = `${directory}\u0000${path}`;
  const known = checks.get(key);
  if (known) return known;
  const request = limited(() => sameRuntime() ? stat(path, directory) : Promise.resolve<Existence>("failed"));
  remember(checks, CACHE_MAX, key, request);
  void request.then((result) => {
    if (result === "failed" && checks.get(key) === request) checks.delete(key);
  });
  return request;
};

const findUniqueByName = (name: string, directory: string): Promise<string | null> => {
  if (!name || !directory) return Promise.resolve(null);
  currentCacheRuntime();
  const key = `${directory}\u0000${name}`;
  const known = names.get(key);
  if (known) return known;
  const request = runtimeFetch(`/api/fs/find-by-name?name=${encodeURIComponent(name)}`, {
    method: "GET",
    cache: "no-store",
    headers: { "x-opencode-directory": directory },
  })
    .then(async (response) => {
      if (!response.ok) return null;
      const parsed = namesReply.safeParse(await response.json().catch(() => null));
      if (!parsed.success || parsed.data.paths.length !== 1) return null;
      const path = parsed.data.paths[0];
      return path ? onUpstreamOf(directory, path) : null;
    })
    .catch(() => null);
  remember(names, NAME_CACHE_MAX, key, request);
  return request;
};

const openFile: MarkdownFileReaders["openFile"] = (directory, location) => {
  const ui = useUIStore.getState();
  if (location.line) ui.openContextFileAtLine(directory, location.path, location.line, location.column ?? 1);
  else ui.openContextFile(directory, location.path);
};

// React's onUpstreamOf: in a session on another machine, a path the reply names is that machine's, so it
// carries the session's node identity to the file view and its save instead of reading as a host path.
const onUpstreamOf = (directory: string, path: string): string => {
  const place = locationOf(directory);
  return place.kind === "node" && locationOf(path).kind === "local" ? directoryKeyOn(place, path) : path;
};

// React leaves file references off on its mobile surfaces (`!isMobileSurfaceRuntime()`).
const phoneSurface = () => platform.idiom === "phone" || host.params.layout === "phone";

export const transcriptFileReaders: MarkdownFileReaders = {
  routePath: (path) => path,
  checkFile,
  findUniqueByName,
  openFile,
};

/**
 * React's useConfirmedInlineFile for a transcript part: once the part settles, the inline code that names
 * a file in the session's directory is confirmed and becomes pressable; a press opens the file.
 */
export function createPartFileLinks(input: { partId: () => string; directory: () => string | null; settled: () => boolean }) {
  const files = signal<ReturnType<typeof createMarkdownFileReferences> | null>(null);
  const pressable = signal<string[]>([]);
  effect(() => {
    const directory = input.directory();
    if (!directory || phoneSurface()) {
      files.set(null);
      return;
    }
    files.set(createMarkdownFileReferences({
      ...transcriptFileReaders,
      routePath: (path) => onUpstreamOf(directory, path),
      directory,
      isCurrent: () => untracked(input.directory) === directory,
    }));
  });
  effect(() => {
    const current = files();
    const partId = input.partId();
    if (!current || !input.settled()) {
      if (untracked(pressable).length > 0) pressable.set([]);
      return;
    }
    let live = true;
    void current.confirmInlineCodes(NativeTranscript.inlineCodes(partId)).then((codes) => {
      if (live && untracked(pressable).join("\0") !== codes.join("\0")) pressable.set(codes);
    }, () => undefined);
    cleanup(() => {
      live = false;
    });
  });
  return {
    pressable,
    press: (event: { code: string; modifiers: Modifiers }) => {
      untracked(files)?.openCode(event);
    },
  };
}
