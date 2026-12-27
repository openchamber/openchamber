import { cleanup, effect, host, platform, signal, untracked } from "nsh";
import type { Modifiers } from "nsh";
import { Transcript as NativeTranscript } from "openchamber-native";
import type { PartLink } from "openchamber-native";
import { z } from "zod";

import { toastContextFileOpenFailure } from "@/lib/contextFileOpenGuard";
import { directoryKeyOn, locationOf } from "@/lib/locations/location";
import { isFilePathWithinDirectory, normalizeFilePath } from "@/lib/path-utils";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { getLanguageFromExtension } from "@/lib/toolHelpers";
import { getDeferredSafeStorage } from "@/stores/utils/safeStorage";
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
const names = new Map<string, Promise<string[] | null>>();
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

const findByName = (name: string, directory: string): Promise<string[] | null> => {
  if (!name || !directory) return Promise.resolve([]);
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
      return parsed.success ? parsed.data.paths.map((path) => onUpstreamOf(directory, path)) : null;
    })
    .catch(() => null);
  remember(names, NAME_CACHE_MAX, key, request);
  return request;
};

const findUniqueByName = async (name: string, directory: string): Promise<string | null> => {
  const paths = await findByName(name, directory);
  return paths?.length === 1 ? paths[0] ?? null : null;
};

export const confirmedReplyFile = async (file: { path: string; resolvedPath: string }, directory: string): Promise<string> => {
  const written = file.resolvedPath;
  if (phoneSurface() || /[\\/]/.test(file.path) || (await checkFile(written, directory)) !== "missing") return written;
  return (await findUniqueByName(file.path, directory)) ?? written;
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

// React confirms no file ahead on its mobile surfaces (`!isMobileSurfaceRuntime()`): a tap looks for it (`useOpenTappedMarkdownFile`).
export const phoneSurface = () => platform.idiom === "phone" || host.params.layout === "phone";

export const transcriptFileReaders: MarkdownFileReaders = {
  routePath: (path) => path,
  checkFile,
  findUniqueByName,
  openFile,
};

const SURPRISES_KEY = "openchamber.nsh.file-name-surprises";
const SURPRISES_MAX = 300;
const surprisesStored = z.array(z.string());
let surprises: Set<string> | undefined;

const knownSurprises = (): Set<string> => {
  if (surprises) return surprises;
  let stored: string[] = [];
  try {
    stored = surprisesStored.safeParse(JSON.parse(getDeferredSafeStorage().getItem(SURPRISES_KEY) ?? "[]")).data ?? [];
  } catch {
    stored = [];
  }
  surprises = new Set(stored);
  return surprises;
};

const endsAsFile = (path: string) => getLanguageFromExtension(path) !== null;

const likelyFile = (directory: string, path: string) => endsAsFile(path) !== knownSurprises().has(`${directory}\0${path}`);

const saidNoFile = async (directory: string, path: string, resolvedPath: string): Promise<boolean> => {
  if (await checks.get(`${directory}\0${resolvedPath}`) !== "missing") return false;
  if (/[\\/]/.test(path)) return true;
  const found = await names.get(`${directory}\0${path}`);
  return found !== undefined && found !== null && found.length !== 1;
};

const learnFiles = (directory: string, answers: ReadonlyArray<{ path: string; file: boolean }>) => {
  const known = knownSurprises();
  let changed = false;
  for (const { path, file } of answers) {
    const key = `${directory}\0${path}`;
    const surprise = endsAsFile(path) !== file;
    if (known.has(key) === surprise) continue;
    changed = true;
    if (surprise) known.add(key);
    else known.delete(key);
  }
  if (!changed) return;
  for (const oldest of known) {
    if (known.size <= SURPRISES_MAX) break;
    known.delete(oldest);
  }
  getDeferredSafeStorage().setItem(SURPRISES_KEY, JSON.stringify([...known]));
};

/**
 * React's useConfirmedInlineFile for a transcript part: once the part settles, the inline code that names
 * a file in the session's directory is confirmed and becomes pressable; a press opens the file.
 */
export function createPartFileLinks(input: { partId: () => string; directory: () => string | null; settled: () => boolean; namesItself?: (url: string) => boolean; showFiles?: () => void }) {
  const files = signal<ReturnType<typeof createMarkdownFileReferences> | null>(null);
  const pressable = signal<string[]>([]);
  const links = signal<PartLink[]>([]);
  const isFileHref = (url: string) => input.namesItself?.(url) ?? false;
  effect(() => {
    const directory = input.directory();
    if (!directory) {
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
    if (phoneSurface()) {
      const codes = NativeTranscript.inlineCodes(partId).filter((raw) => current.resolve(raw, "probe", "path") !== null);
      if (untracked(pressable).join("\0") !== codes.join("\0")) pressable.set(codes);
      return;
    }
    const directory = untracked(input.directory) ?? "";
    const named = NativeTranscript.inlineCodes(partId).flatMap((raw) => {
      const reference = current.resolve(raw, "probe", "path");
      return reference ? [{ raw, path: reference.path, resolvedPath: reference.resolvedPath }] : [];
    });
    const show = (codes: string[]) => {
      if (untracked(pressable).join("\0") !== codes.join("\0")) pressable.set(codes);
    };
    show(named.filter(({ path }) => likelyFile(directory, path)).map(({ raw }) => raw));
    let live = true;
    void current.confirmInlineCodes(named.map(({ raw }) => raw)).then(async (codes) => {
      if (!live) return;
      show(codes);
      const files = new Set(codes);
      const answers = await Promise.all(named.map(async ({ raw, path, resolvedPath }) => {
        const file = files.has(raw);
        return file || await saidNoFile(directory, path, resolvedPath) ? [{ path, file }] : [];
      }));
      learnFiles(directory, answers.flat());
    }, () => { if (live) show([]); });
    cleanup(() => {
      live = false;
    });
  });
  effect(() => {
    const current = files();
    const partId = input.partId();
    if (!current || !input.settled() || phoneSurface()) {
      if (untracked(links).length > 0) links.set([]);
      return;
    }
    let live = true;
    const listed = NativeTranscript.links(partId);
    void Promise.all(listed.map(({ url, text }) => isFileHref(url) ? current.confirm(url, "href") : current.confirm(text, "path"))).then((paths) => {
      if (!live) return;
      const confirmed = listed.filter((_, at) => paths[at] !== null);
      if (confirmed.length > 0 || untracked(links).length > 0) links.set(confirmed);
    }, () => undefined);
    cleanup(() => {
      live = false;
    });
  });
  const openTapped = async (current: ReturnType<typeof createMarkdownFileReferences>, raw: string) => {
    const directory = untracked(input.directory);
    const partId = untracked(input.partId);
    const reference = current.resolve(raw, "probe", "path");
    if (!directory || !reference) return;
    const check = await checkFile(reference.resolvedPath, directory);
    const named = check === "missing" && !/[\\/]/.test(reference.path) ? await findByName(reference.path, directory) : [];
    if (untracked(files) !== current || untracked(input.partId) !== partId || !current.resolve(raw, "probe", "path")) return;
    if (check === "failed" || !named || named.length > 1) toastContextFileOpenFailure(reference.resolvedPath, { reason: "unreadable", message: null });
    else if (check === "missing" && named.length === 0) toastContextFileOpenFailure(reference.resolvedPath, { reason: "missing" });
    else if (current.open(raw, named[0] ?? reference.resolvedPath)) input.showFiles?.();
  };
  return {
    pressable,
    links,
    pressLink: (event: { url: string; text: string; modifiers: Modifiers }): boolean =>
      !untracked(() => isFileHref(event.url)) && (untracked(files)?.openCode({ code: event.text, modifiers: event.modifiers }) ?? false),
    press: (event: { code: string; modifiers: Modifiers }) => {
      const current = untracked(files);
      if (!current) return;
      if (phoneSurface()) void openTapped(current, event.code);
      else current.openCode(event);
    },
  };
}
