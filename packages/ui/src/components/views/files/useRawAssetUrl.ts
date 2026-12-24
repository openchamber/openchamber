import React from 'react';
import { refreshRuntimeUrlAuthToken } from '@/lib/runtime-auth';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { getRuntimeApiBaseUrl, getRuntimeKey, MOBILE_DISCONNECTED_RUNTIME_KEY, subscribeRuntimeEndpointChanged, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { AssetTooLargeError, readAssetBlob, runtimeAssetsNeedFetch } from '@/lib/runtime-asset';
import { MAX_OPEN_FILE_BYTES } from '@/lib/fileOpenLimits';
import { afterDelay } from '@/lib/timing/afterDelay';


type RawAssetRequest = { runtime: string; path: string; directory: string; revision: string; outsideWorkspace: boolean; maxBytes?: number };

type RawAssetUrl = {
  src: string;
  loading: boolean;
  tooLarge: boolean;
  renew: () => Promise<string>;
};

type RefreshUrlToken = (apiBaseUrl: string) => Promise<string>;

export const RAW_ASSET_READ_FAILED = 'filesView.error.readFileFailed';
export const RAW_ASSET_TOO_LARGE = 'filesView.artifact.media.tooLarge';

const rawAssetUrl = (request: Pick<RawAssetRequest, 'path' | 'directory' | 'outsideWorkspace'>): string => (
  getRuntimeUrlResolver().authenticatedAsset('/api/fs/raw', {
    path: request.path,
    allowOutsideWorkspace: request.outsideWorkspace ? 'true' : undefined,
    directory: request.directory || undefined,
  })
);

export const useRawAssetUrl = (
  request: RawAssetRequest | null,
  reportError: (message: string | null) => void,
  refreshUrlToken: RefreshUrlToken = refreshRuntimeUrlAuthToken,
): RawAssetUrl => {
  const runtime = request?.runtime ?? '';
  const path = request?.path ?? '';
  const directory = request?.directory ?? '';
  const revision = request?.revision ?? '';
  const outsideWorkspace = request?.outsideWorkspace ?? false;
  const maxBytes = request?.maxBytes ?? MAX_OPEN_FILE_BYTES;
  const needsFetch = runtimeAssetsNeedFetch();
  const resolver = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeUrlResolver, getRuntimeUrlResolver);
  const key = path && getRuntimeKey() !== MOBILE_DISCONNECTED_RUNTIME_KEY
    ? JSON.stringify([runtime, path, directory, revision, outsideWorkspace, needsFetch]) : '';
  const [held, setHeld] = React.useState<{ key: string; resolver: typeof resolver; signal: AbortSignal; url: string; tooLarge?: boolean } | null>(null);

  const mint = React.useCallback(async (): Promise<string> => {
    await refreshUrlToken(getRuntimeApiBaseUrl());
    if (resolver !== getRuntimeUrlResolver()) throw new DOMException('Runtime changed', 'AbortError');
    return rawAssetUrl({ path, directory, outsideWorkspace });
  }, [path, directory, outsideWorkspace, refreshUrlToken, resolver]);

  React.useEffect(() => {
    if (!key || resolver !== getRuntimeUrlResolver()) return;
    const controller = new AbortController();
    const read = needsFetch ? new AbortController() : null;
    let objectUrl: string | undefined;
    const release = () => {
      if (controller.signal.aborted) return;
      controller.abort();
      read?.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    const unsubscribe = subscribeRuntimeEndpointWillChange(release);
    const load = async () => {
      const cancelDeadline = read && afterDelay(30_000 * maxBytes / MAX_OPEN_FILE_BYTES, () => read.abort());
      try {
        let url: string;
        if (read) {
          const { signal } = read;
          const response = await runtimeFetch('/api/fs/raw', {
            query: { path, directory: directory || undefined, allowOutsideWorkspace: outsideWorkspace ? 'true' : undefined },
            signal,
          });
          if (!response.ok) throw new Error(RAW_ASSET_READ_FAILED);
          const blob = await readAssetBlob(response, maxBytes, signal);
          if (controller.signal.aborted) return;
          objectUrl = URL.createObjectURL(blob);
          url = objectUrl;
        } else {
          url = await mint();
        }
        if (controller.signal.aborted) return;
        setHeld({ key, resolver, signal: controller.signal, url });
        reportError(null);
      } catch (error) {
        if (controller.signal.aborted) return;
        const tooLarge = error instanceof AssetTooLargeError;
        reportError(tooLarge ? RAW_ASSET_TOO_LARGE : !needsFetch && error instanceof Error ? error.message : RAW_ASSET_READ_FAILED);
        setHeld({ key, resolver, signal: controller.signal, tooLarge, url: needsFetch ? '' : rawAssetUrl({ path, directory, outsideWorkspace }) });
      } finally {
        cancelDeadline?.();
      }
    };
    void load();
    return () => {
      unsubscribe();
      release();
    };
  }, [key, mint, reportError, path, directory, outsideWorkspace, needsFetch, maxBytes, resolver]);

  const current = key && held?.key === key && held.resolver === resolver && !held.signal.aborted ? held : null;
  const renew = React.useCallback(async (): Promise<string> => {
    if (!key || resolver !== getRuntimeUrlResolver() || current?.signal.aborted) return '';
    if (needsFetch) return current?.url ?? '';
    const url = await mint();
    setHeld((previous) => (previous === current && current ? { ...current, url } : previous));
    return url;
  }, [key, mint, needsFetch, current, resolver]);

  return { src: current?.url ?? '', loading: Boolean(key) && !current, tooLarge: Boolean(current?.tooLarge), renew };
};
