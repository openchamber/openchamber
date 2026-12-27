import { cleanup, effect, platform, signal, untracked } from "nsh";

import type { PopupImageSource } from "@/components/chat/message/types";

import { dataUrlOf } from "./composer/attachments";

type Held = { abort: AbortController; src?: string; failed: boolean };
type Run = (task: () => Promise<Blob>) => Promise<Blob | undefined>;

const DRAWABLE = /^(?:data|blob|https?|file):|^\//i;
const now: Run = (task) => task();

export const drawsFromBytes = (item: PopupImageSource): boolean => !DRAWABLE.test(item.url) && Boolean(item.blob || item.load);

const drawable = async (blob: Blob): Promise<string> => (
  platform.os === "web" ? URL.createObjectURL(blob) : dataUrlOf(blob.type, new Uint8Array(await blob.arrayBuffer()))
);
const release = (src: string | undefined) => {
  if (src && platform.os === "web") URL.revokeObjectURL(src);
};

export function createPictureBytes(wanted: () => readonly PopupImageSource[], run: Run = now) {
  const held = new Map<string, Held>();
  const version = signal(0);
  const changed = () => version.update((count) => count + 1);

  const drop = (url: string) => {
    const entry = held.get(url);
    if (!entry) return;
    held.delete(url);
    entry.abort.abort();
    release(entry.src);
  };
  const read = (item: PopupImageSource) => {
    const entry: Held = { abort: new AbortController(), failed: false };
    const { signal: stop } = entry.abort;
    held.set(item.url, entry);
    void run(async () => item.blob ?? await item.load?.(stop) ?? Promise.reject(new Error("No picture bytes")))
      .then((blob) => blob && !stop.aborted ? drawable(blob) : undefined)
      .then((src) => {
        if (!src) return;
        if (stop.aborted) {
          release(src);
          return;
        }
        entry.src = src;
        changed();
      })
      .catch(() => {
        if (stop.aborted) return;
        entry.failed = true;
        changed();
      });
  };

  effect(() => {
    const items = wanted().filter(drawsFromBytes);
    untracked(() => {
      const urls = new Set(items.map(({ url }) => url));
      for (const url of [...held.keys()]) if (!urls.has(url)) drop(url);
      for (const item of items) if (!held.has(item.url)) read(item);
    });
  });
  cleanup(() => {
    for (const url of [...held.keys()]) drop(url);
  });

  const at = (url: string | undefined) => {
    version();
    return url === undefined ? undefined : held.get(url);
  };
  return {
    src: (url: string | undefined): string | undefined => at(url)?.src,
    failed: (url: string | undefined): boolean => at(url)?.failed ?? false,
    retry: (item: PopupImageSource) => {
      if (!held.has(item.url)) return;
      drop(item.url);
      read(item);
      changed();
    },
  };
}
