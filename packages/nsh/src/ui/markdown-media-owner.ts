import { cleanup } from "nsh";

import { markdownMediaFilename } from "@/components/chat/markdown/markdownVideo";

import { captureRuntimeInstance } from "../state/runtime-switch";

type Scope =
  | { mode: "assistant"; directory: string; sessionId: string; messageId: string }
  | { mode: "document"; filePath: string; workspaceRoot: string | null }
  // React's document mode without `documentAssets` (raw HTML outside a file): sources draw as they are,
  // but a project upload route reads through the runtime.
  | { mode: "page" }
  | { mode: "local" };

type MediaAsset = { src: string; load?: () => Promise<Blob>; release?: () => void };
type Options = {
  scope: Scope;
  isCurrent: () => boolean;
  validateDataImage: (src: string, signal: AbortSignal) => Promise<MediaAsset | null>;
  prepareAssistantImages: (
    scope: Extract<Scope, { mode: "assistant" }>,
    sources: readonly string[],
    signal: AbortSignal,
  ) => Promise<ReadonlyMap<string, MediaAsset | Promise<MediaAsset | null>>>;
  readDocumentImage: (
    scope: Extract<Scope, { mode: "document" }>,
    source: string,
    signal: AbortSignal,
  ) => Promise<MediaAsset | null>;
  /** A local video's playable URL: an authenticated asset URL, since the player streams it. Absent where the host has none (VS Code). */
  resolveLocalVideo?: (scope: Exclude<Scope, { mode: "local" | "page" }>, source: string, signal: AbortSignal) => Promise<MediaAsset | null>;
  /** React's project upload read (`/api/source-control/<id>/uploads/<key>/<name>?…` through `runtimeFetch`, as a blob URL) in a document without `documentAssets`. Absent: the route draws as it is. */
  readProjectUpload?: (source: string, signal: AbortSignal) => Promise<MediaAsset | null>;
  /** React's remote video recovery: for a runtime-owned `/api/fs/raw` URL with an `oc_url_token`, the token refreshed (`refreshRuntimeUrlAuthToken`) and the URL made again (`authenticatedAsset`); null for any other URL. Absent: a failed remote video fails. */
  refreshRemoteVideo?: (source: string, signal: AbortSignal) => Promise<MediaAsset | null>;
};

type Registration = { source: string; key: symbol; alt?: string };
type GalleryItem = { src: string; filename: string; load?: () => Promise<Blob> };


const ASSISTANT_IMAGE_LIMIT = 12;
const PROJECT_UPLOAD_ROUTE = /^\/api\/source-control\/[^/?#]+\/uploads\/[A-Za-z0-9_-]{16,}\/[^/?#]+\?/;
const REMOTE_IMAGE = /^(?:https?:)?\/\//i;
const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif|webp);base64,/i;
const videoKey = (source: string) => `video\0${source}`;
const assistantFile = (source: string) => !REMOTE_IMAGE.test(source) && !/^data:/i.test(source);

const asksForNetworkServer = (source: string): boolean => {
  if (!URL.canParse(source, "http://app.local")) return false;
  const { pathname, searchParams } = new URL(source, "http://app.local");
  return pathname.toLowerCase().startsWith("/api/") && [...searchParams.values()].some((value) => /^[\s"']*[\\/]{2}/.test(value));
};

// A native document owns its image grants and blob URLs; a hidden or changed owner must release them.
//
// Wired in markdown-renderer-impl.tsx (`MarkdownContent`, `renderImage`, `renderCustom`): the host passes
// the runtime reads as `mediaReaders`, and an image asks `resolve` only once TextView reports it near the
// screen (`onImageNear`, `patches/nsh-text-view-image-visibility.patch`), as React's useNearMedia gates
// useMediaSource; the first image near the screen still prepares the grant batch for every registered
// chat image, as React's owner does. An engine without that patch reports nothing, and a settled reply
// resolves all its images at once. The renderer also lays a settled reply's paragraph of several images
// out as React's row, plays a document's bare video URL paragraph, picks a document image's `srcset` or
// `<picture>` candidate for the screen and registers that one (with `patches/nsh-text-view-image-sources.patch`;
// without it TextView drops those attributes and `src` loads), and retries a failed video as React does
// (`resolveVideo` with `refresh`, `refreshVideo` for a runtime-owned remote URL). A document without
// `documentAssets` (`page`) reads a project upload route through `readProjectUpload`. Not carried over: an
// HTML `<video>` element, which TextView drops. The chat's text (src/chat/reply-pictures.tsx) has an owner too.
export function createMarkdownMediaOwner(options: Options) {
  const { scope } = options;
  const sameRuntime = captureRuntimeInstance();
  const lifetime = new AbortController();
  const current = () => !lifetime.signal.aborted && sameRuntime() && options.isCurrent();
  const registrations = new Map<symbol, string>();
  const alts = new Map<symbol, string>();
  const assetsBySource = new Map<string, Promise<MediaAsset | null>>();

  const release = (asset: MediaAsset | null | undefined) => asset?.release?.();
  const forget = (source: string) => {
    const read = assetsBySource.get(source);
    if (!read) return;
    assetsBySource.delete(source);
    void read.then(release, () => undefined);
  };
  cleanup(() => {
    lifetime.abort();
    for (const source of assetsBySource.keys()) forget(source);
    registrations.clear();
    alts.clear();
  });

  const remember = (source: string, read: Promise<MediaAsset | null>) => {
    assetsBySource.set(source, read);
    void read.then((asset) => {
      if (!asset && assetsBySource.get(source) === read) assetsBySource.delete(source);
    });
    return read;
  };

  const eligible = () => [...new Set(registrations.values())].slice(0, ASSISTANT_IMAGE_LIMIT);
  const register = (source: string, alt = "") => {
    const key = Symbol();
    registrations.set(key, source);
    alts.set(key, alt);
    return {
      image: { key, source, alt },
      unregister: () => {
        registrations.delete(key);
        alts.delete(key);
        if ([...registrations.values()].includes(source)) return;
        forget(source);
        forget(videoKey(source));
      },
    };
  };

  const assistantImage = async (source: string, assistant: Extract<Scope, { mode: "assistant" }>) => {
    // Siblings register in the same render. Request one grant batch after they all register.
    await Promise.resolve();
    const sources = eligible();
    if (!current() || !sources.includes(source)) return null;
    const missing = sources.filter((item) => assistantFile(item) && !assetsBySource.has(item));
    if (missing.length > 0) {
      const batch = options.prepareAssistantImages(assistant, missing, lifetime.signal);
      for (const item of missing) remember(item, batch.then((assets) => assets.get(item) ?? null, () => null));
    }
    return assetsBySource.get(source) ?? null;
  };

  const resolve = async (image: Registration): Promise<MediaAsset | null> => {
    const { source, key } = image;
    const registered = () => current() && registrations.get(key) === source;
    if (!registered()) return null;
    if (scope.mode === "assistant" && REMOTE_IMAGE.test(source)) return null;
    if (scope.mode === "assistant" && !eligible().includes(source)) return null;
    if (/^data:/i.test(source)) {
      if (!DATA_IMAGE.test(source)) return null;
      const read = assetsBySource.get(source)
        ?? remember(source, options.validateDataImage(source, lifetime.signal).catch(() => null));
      const asset = await read;
      return registered() && assetsBySource.get(source) === read ? asset : null;
    }
    if (asksForNetworkServer(source)) return null;
    if (REMOTE_IMAGE.test(source) || scope.mode === "local") return { src: source };
    if (scope.mode === "page") {
      const readProjectUpload = options.readProjectUpload;
      if (!readProjectUpload || !PROJECT_UPLOAD_ROUTE.test(source)) return { src: source };
      const read = assetsBySource.get(source)
        ?? remember(source, readProjectUpload(source, lifetime.signal).catch(() => null));
      const asset = await read;
      return registered() && assetsBySource.get(source) === read ? asset : null;
    }
    if (scope.mode === "assistant") {
      const asset = await assistantImage(source, scope);
      return registered() ? asset : null;
    }

    const read = assetsBySource.get(source)
      ?? remember(source, options.readDocumentImage(scope, source, lifetime.signal).catch(() => null));
    const asset = await read;
    return registered() && assetsBySource.get(source) === read ? asset : null;
  };

  // A video streams from its URL: a remote one plays as it is, in chat too; a local one asks the host.
  // `refresh` asks again past the kept read, as React's retry after a playback error resolves with `refresh`.
  const resolveVideo = async (image: Registration, refresh = false): Promise<MediaAsset | null> => {
    const { source, key } = image;
    const registered = () => current() && registrations.get(key) === source;
    if (!registered() || /^data:/i.test(source)) return null;
    if (asksForNetworkServer(source)) return null;
    if (REMOTE_IMAGE.test(source) || scope.mode === "local" || scope.mode === "page") return { src: source };
    if (scope.mode === "assistant" && !eligible().includes(source)) return null;
    const resolveLocalVideo = options.resolveLocalVideo;
    if (!resolveLocalVideo) return null;
    if (refresh) forget(videoKey(source));
    // Kept with the images so the last view leaving, or the owner going, releases it.
    const read = assetsBySource.get(videoKey(source))
      ?? remember(videoKey(source), resolveLocalVideo(scope, source, lifetime.signal).catch(() => null));
    const asset = await read;
    return registered() && assetsBySource.get(videoKey(source)) === read ? asset : null;
  };

  // React's recovery of a remote video whose URL token expired: the host refreshes a runtime-owned
  // URL; any other URL, or a host without the reader, has none.
  const refreshVideo = async (image: Registration): Promise<MediaAsset | null> => {
    const { source, key } = image;
    const registered = () => current() && registrations.get(key) === source;
    const refreshRemoteVideo = options.refreshRemoteVideo;
    if (!registered() || !refreshRemoteVideo || !REMOTE_IMAGE.test(source)) return null;
    const asset = await refreshRemoteVideo(source, lifetime.signal).catch(() => null);
    return registered() ? asset : null;
  };

  // The image viewer pages through the document's images in the order they were registered,
  // which is the order the renderer lays them out. Images that fail to resolve are left out.
  const gallery = async (image: Registration): Promise<{ items: GalleryItem[]; index: number } | null> => {
    const entries = [...registrations.entries()];
    const resolved = await Promise.all(entries.map(([key, source]) => resolve({ key, source })));
    if (!current()) return null;
    const items: GalleryItem[] = [];
    let index = -1;
    resolved.forEach((asset, at) => {
      if (!asset) return;
      const [key, source] = entries[at];
      if (key === image.key) index = items.length;
      items.push({ src: asset.src, filename: markdownMediaFilename(source, alts.get(key)), load: asset.load });
    });
    return index < 0 ? null : { items, index };
  };

  return { register, resolve, resolveVideo, refreshVideo, gallery };
}
