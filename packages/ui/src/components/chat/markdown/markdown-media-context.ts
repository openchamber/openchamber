import React from 'react';
import type { ShowToolPopup, ToolPopupContent } from '../message/types';
import { isVSCodeRuntime } from '@/lib/desktop';
import { fetchBypassingRuntimeBridge, runtimeFetch } from '@/lib/runtime-fetch';
import { AssetTooLargeError, readAssetBlob, runtimeAssetsNeedFetch } from '@/lib/runtime-asset';
import { MAX_OPEN_FILE_BYTES } from '@/lib/fileOpenLimits';
import { getRuntimeKey, MOBILE_DISCONNECTED_RUNTIME_KEY } from '@/lib/runtime-switch';
import { refreshRuntimeUrlAuthToken } from '@/lib/runtime-auth';
import { afterDelay } from '@/lib/timing/afterDelay';
import { getRuntimeUrlResolver, type RuntimeUrlQuery } from '@/lib/runtime-url';
import { isFilePathWithinDirectory, isForeignNetworkPath } from '@/lib/path-utils';
import { isMarkdownDocumentReference, resolveMarkdownDocumentReference } from '@/components/views/files/previews/useMarkdownLocalAssets';
import { getPreparedMarkdownImageUrl, isLocalMarkdownImageSource, loadMessageImageBlob, loadPreparedImageAsDataUrl, prepareLocalMarkdownImages, resolveMarkdownImageSource, resolveWorkspaceMarkdownImageSource, type PreparedMarkdownImage } from './markdownImageAssets';

export type MarkdownDocumentAssets = {
  filePath: string;
  workspaceRoot: string | null;
  onOpenFile: (absolutePath: string) => void;
  colorScheme: 'light' | 'dark';
};

const PROJECT_UPLOAD_ROUTE_RE = /^\/api\/source-control\/[\w-]+\/uploads\/[A-Za-z0-9_-]{16,}\/(?!(?:\.|%2e){1,2}\?)[^\\/?#\s]+\?/i;
const MEDIA_READ_TIMEOUT_MS = 30_000;

type VideoTarget = {
  route: string;
  query?: { path: string; directory?: string; allowOutsideWorkspace?: string; outsideFileGrant?: string };
};

const asksForNetworkServer = (source: string): boolean => {
  if (!URL.canParse(source, 'http://app.local')) return false;
  const { pathname, searchParams } = new URL(source, 'http://app.local');
  return pathname.toLowerCase().startsWith('/api/') && [...searchParams.values()].some((value) => /^[\s"']*[\\/]{2}/.test(value));
};

export class VideoPreviewLimit extends Error {
  constructor(readonly target: VideoTarget, readonly reason: 'size' | 'deadline') {
    super('Video preview stopped at its limit');
  }
}

type GalleryImage = { source: string; filename: string; element: HTMLElement; resolve: () => Promise<string>; load: (signal?: AbortSignal) => Promise<Blob> };
const galleries = new Map<string, Set<GalleryImage>>();

type LinkedAbortSignal = { signal: AbortSignal; dispose: () => void };

const linkAbortSignals = (signals: readonly AbortSignal[]): LinkedAbortSignal => {
  const any = AbortSignal.any;
  if (any) return { signal: any.call(AbortSignal, [...signals]), dispose: () => undefined };
  const controller = new AbortController();
  const listeners: Array<{ signal: AbortSignal; listener: () => void }> = [];
  const dispose = () => {
    for (const { signal, listener } of listeners) signal.removeEventListener('abort', listener);
    listeners.length = 0;
  };
  const abortFrom = (source: AbortSignal) => {
    if (controller.signal.aborted) return;
    dispose();
    controller.abort(source.reason);
  };
  for (const signal of signals) {
    if (signal.aborted) {
      abortFrom(signal);
      break;
    }
    const listener = () => abortFrom(signal);
    signal.addEventListener('abort', listener, { once: true });
    listeners.push({ signal, listener });
  }
  return { signal: controller.signal, dispose };
};

type MediaOwner = {
  mode: 'assistant' | 'local' | 'document';
  sessionId?: string;
  messageId?: string;
  directory: string;
  documentAssets?: Pick<MarkdownDocumentAssets, 'filePath' | 'workspaceRoot'>;
};

export class MarkdownMediaOwner {
  controller = new AbortController();
  private disposed = false;
  private sources = new Map<string, number>();
  private batch: Promise<Map<string, PreparedMarkdownImage>> | undefined;
  private refreshing: Promise<Map<string, PreparedMarkdownImage>> | undefined;
  private documentUrls = new Map<string, Promise<string>>();
  private runtimeKey = getRuntimeKey();
  private resolver = getRuntimeUrlResolver();
  constructor(readonly options: MediaOwner) {}

  connect(): void {
    if (!this.disposed && this.controller.signal.aborted) this.controller = new AbortController();
  }

  register(source: string): () => void {
    this.sources.set(source, (this.sources.get(source) ?? 0) + 1);
    return () => {
      const count = (this.sources.get(source) ?? 1) - 1;
      if (count) this.sources.set(source, count); else this.sources.delete(source);
    };
  }

  private check(signal: AbortSignal): void {
    if (signal.aborted || this.disposed || this.runtimeKey !== getRuntimeKey() || this.resolver !== getRuntimeUrlResolver()) throw new DOMException('Media owner changed', 'AbortError');
  }

  async resolve(source: string, video = false, refresh = false, playback?: AbortSignal): Promise<string> {
    const signal = this.controller.signal;
    this.check(signal);
    const { mode, directory, sessionId, messageId, documentAssets } = this.options;
    if (mode === 'assistant') {
      await Promise.resolve();
      this.check(signal);
      if (![...this.sources.keys()].slice(0, 12).includes(source)) throw new Error('Message media limit');
    }
    const remote = /^(?:https?:)?\/\//i.test(source);
    if (remote) {
      if (mode !== 'document' && !video) throw new Error('Remote chat image');
      return source;
    }
    if (/^data:/i.test(source)) return resolveMarkdownImageSource(source, signal);
    if ((mode === 'local' || (mode === 'document' && !documentAssets)) && asksForNetworkServer(source)) throw new Error('Media source is unavailable');
    if (video && this.runtimeKey === MOBILE_DISCONNECTED_RUNTIME_KEY) throw new Error('Runtime disconnected');
    if (mode === 'document') {
      if (!documentAssets) {
        if (!PROJECT_UPLOAD_ROUTE_RE.test(source)) return source;
        if (video) return runtimeAssetsNeedFetch() ? this.readVideo({ route: source }, signal, playback) : source;
        const read = this.readDocumentImage(source, source, undefined, signal);
        void read.catch(() => { if (this.documentUrls.get(source) === read) this.documentUrls.delete(source); });
        return read;
      }
      if (!isMarkdownDocumentReference(source)) throw new Error('Document source is unavailable');
      const path = resolveMarkdownDocumentReference(documentAssets.filePath, source);
      if (isForeignNetworkPath(path, documentAssets.filePath)) throw new Error('Document source is unavailable');
      const workspace = documentAssets.workspaceRoot;
      const query = { path, directory: workspace || undefined, allowOutsideWorkspace: workspace && isFilePathWithinDirectory(path, workspace) ? undefined : 'true' };
      if (video) {
        if (isVSCodeRuntime()) throw new Error('Video bridge is unavailable');
        if (runtimeAssetsNeedFetch()) return this.readVideo({ route: '/api/fs/raw', query }, signal, playback);
        await refreshRuntimeUrlAuthToken();
        this.check(signal);
        return getRuntimeUrlResolver().authenticatedAsset('/api/fs/raw', query);
      }
      return this.readDocumentImage(path, '/api/fs/raw', query, signal);
    }
    if (mode === 'local') return source;
    if (isVSCodeRuntime()) {
      if (video) throw new Error('Video bridge is unavailable');
      const url = await resolveWorkspaceMarkdownImageSource(source, directory, signal);
      this.check(signal);
      return url;
    }
    if (!sessionId || !messageId) throw new Error('Missing media owner');
    await Promise.resolve();
    this.check(signal);
    const sources = [...this.sources.keys()].slice(0, 12);
    if (!sources.includes(source)) throw new Error('Message media limit');
    if (!this.batch || refresh) {
      if (refresh && this.refreshing) this.batch = this.refreshing;
      else {
        this.batch = prepareLocalMarkdownImages({ sources: sources.filter(isLocalMarkdownImageSource), directory, sessionId, messageId, signal });
        if (refresh) {
          const pending = this.batch;
          this.refreshing = pending;
          void pending.finally(() => { if (this.refreshing === pending) this.refreshing = undefined; }).catch(() => {});
        }
      }
    }
    const prepared = (await this.batch).get(source);
    this.check(signal);
    if (prepared?.status !== 'ready') throw new Error('Image is unavailable');
    if (runtimeAssetsNeedFetch()) {
      if (video) return this.readVideo({
        route: '/api/fs/raw',
        query: {
          path: prepared.path, directory,
          allowOutsideWorkspace: prepared.outsideFileGrant ? 'true' : undefined,
          outsideFileGrant: prepared.outsideFileGrant,
        },
      }, signal, playback);
      const url = await loadPreparedImageAsDataUrl(prepared, directory, signal);
      this.check(signal);
      return url;
    }
    await refreshRuntimeUrlAuthToken();
    this.check(signal);
    return getPreparedMarkdownImageUrl(prepared, directory);
  }

  private async readVideo(target: VideoTarget, owner: AbortSignal, playback?: AbortSignal): Promise<string> {
    const lifetime = linkAbortSignals(playback ? [owner, playback] : [owner]);
    const deadline = new AbortController();
    const cancelDeadline = afterDelay(MEDIA_READ_TIMEOUT_MS, () => deadline.abort());
    const read = linkAbortSignals([lifetime.signal, deadline.signal]);
    try {
      this.check(read.signal);
      const response = await runtimeFetch(target.route, { query: target.query, signal: read.signal });
      if (!response.ok) throw new Error(`Video read failed (${response.status})`);
      const blob = await readAssetBlob(response, MAX_OPEN_FILE_BYTES, read.signal);
      this.check(read.signal);
      const url = URL.createObjectURL(blob);
      lifetime.signal.addEventListener('abort', () => URL.revokeObjectURL(url), { once: true });
      return url;
    } catch (error) {
      lifetime.dispose();
      if (error instanceof AssetTooLargeError) throw new VideoPreviewLimit(target, 'size');
      if (deadline.signal.aborted) {
        this.check(lifetime.signal);
        throw new VideoPreviewLimit(target, 'deadline');
      }
      throw error;
    } finally {
      cancelDeadline();
      read.dispose();
    }
  }

  private readDocumentImage(key: string, path: string, query: RuntimeUrlQuery | undefined, signal: AbortSignal): Promise<string> {
    const cached = this.documentUrls.get(key);
    if (cached) return cached;
    const pending = (async () => {
      const deadline = new AbortController();
      const cancelDeadline = afterDelay(MEDIA_READ_TIMEOUT_MS, () => deadline.abort(new DOMException('Image read timed out', 'TimeoutError')));
      const linked = linkAbortSignals([signal, deadline.signal]);
      try {
        const response = await runtimeFetch(path, { query, signal: linked.signal });
        if (!response.ok) throw new Error(`Image read failed (${response.status})`);
        if (response.headers.get('content-type')?.toLowerCase().startsWith('video/')) {
          await response.body?.cancel();
          throw new Error('Video cannot be displayed as an image');
        }
        const blob = await response.blob();
        if (blob.size > 25 * 1024 * 1024) throw new Error('Image too large for preview');
        this.check(signal);
        return URL.createObjectURL(blob);
      } finally {
        cancelDeadline();
        linked.dispose();
      }
    })();
    this.documentUrls.set(key, pending);
    return pending;
  }

  async load(source: string, abort?: AbortSignal): Promise<Blob> {
    const linked = abort ? linkAbortSignals([this.controller.signal, abort]) : null;
    const signal = linked?.signal ?? this.controller.signal;
    try {
      const { mode, directory, sessionId, messageId } = this.options;
      if (mode === 'assistant' && !isVSCodeRuntime() && isLocalMarkdownImageSource(source)) {
        if (!sessionId || !messageId) throw new Error('Missing media owner');
        return await loadMessageImageBlob({ source, directory, sessionId, messageId, signal });
      }
      const url = await this.resolve(source);
      if (!/^(?:data|blob):/i.test(url)) throw new Error('Image cannot be saved');
      return await (await fetchBypassingRuntimeBridge(url, { signal })).blob();
    } finally {
      linked?.dispose();
    }
  }

  addGallery(image: GalleryImage): () => void {
    const key = `${this.runtimeKey}\0${this.options.sessionId ?? ''}\0${this.options.messageId ?? ''}`;
    let entries = galleries.get(key);
    if (!entries) { entries = new Set(); galleries.set(key, entries); }
    entries.add(image);
    return () => { entries.delete(image); if (!entries.size) galleries.delete(key); };
  }

  async openGallery(element: HTMLElement, show: (content: ToolPopupContent) => void): Promise<void> {
    const signal = this.controller.signal;
    this.check(signal);
    const key = `${this.runtimeKey}\0${this.options.sessionId ?? ''}\0${this.options.messageId ?? ''}`;
    const entries = [...galleries.get(key) ?? []].filter((entry) => entry.element.isConnected)
      .sort((a, b) => a.element.compareDocumentPosition(b.element) & 4 ? -1 : 1);
    const results = await Promise.allSettled(entries.map((entry) => entry.resolve()));
    this.check(signal);
    const gallery = entries.flatMap((entry, index) => {
      const result = results[index];
      return result?.status === 'fulfilled'
        ? [{ url: result.value, filename: entry.filename, element: entry.element, load: entry.load, protected: !/^(?:data|blob):/i.test(result.value) }]
        : [];
    });
    const index = gallery.findIndex((entry) => entry.element === element);
    const current = gallery[index];
    if (!current) return;
    const sources = gallery.map(({ url, filename, load, protected: guarded }) => ({ url, filename, load, protected: guarded }));
    show({ open: true, title: current.filename, content: '', metadata: { tool: 'markdown-image-preview', filename: current.filename }, image: { ...sources[index], gallery: sources, index } });
  }

  disconnect(): void {
    this.controller.abort();
    for (const pending of this.documentUrls.values()) void pending.then((url) => URL.revokeObjectURL(url), () => {});
    this.documentUrls.clear();
    this.batch = undefined;
    this.refreshing = undefined;
  }

  dispose(): void {
    this.disposed = true;
    this.disconnect();
  }
}

type MarkdownMediaContextValue = {
  owner: MarkdownMediaOwner;
  mode: MediaOwner['mode'];
  settled: boolean;
  documentAssets?: MarkdownDocumentAssets;
  onShowPopup?: ShowToolPopup;
};
export const MediaContext = React.createContext<MarkdownMediaContextValue | null>(null);
export const MarkdownMediaLinkContext = React.createContext(false);
export const useMarkdownMedia = () => React.useContext(MediaContext);
