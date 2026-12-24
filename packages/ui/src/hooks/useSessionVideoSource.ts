import React from 'react';
import { prepareLocalMarkdownImages } from '@/components/chat/markdown/markdownImageAssets';
import { isVSCodeRuntime } from '@/lib/desktop';
import { directoryKeyOn, locationOf, routesToUpstream, upstreamKeyOf } from '@/lib/locations/location';
import { MAX_MEDIA_BYTES, readGeneratedVideo, VIDEO_MIME, type SessionImage } from '@/lib/opencode/session-images';
import type { VideoNotice } from '@/lib/opencode/session-notices';
import { isFilePathWithinDirectory, toAbsoluteFilePath } from '@/lib/path-utils';
import { refreshRuntimeUrlAuthToken } from '@/lib/runtime-auth';
import { readAssetBlob, runtimeAssetsNeedFetch } from '@/lib/runtime-asset';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';

type Source = SessionImage['source'];

const RELOAD_AFTER_MS = 10_000;

async function rawFileQuery(source: Extract<Source, { kind: 'path' }>, directory: string, signal: AbortSignal) {
  const path = toAbsoluteFilePath(directory, directoryKeyOn(locationOf(directory), source.path));
  if (isFilePathWithinDirectory(path, directory)) {
    if (!routesToUpstream(path, upstreamKeyOf(directory))) throw new Error('Wrong video location');
    return { directory, path };
  }
  const reference = source.reference ?? source.path;
  const prepared = (await prepareLocalMarkdownImages({
    sources: [reference], directory, sessionId: source.sessionId, messageId: source.messageId, signal,
  })).get(reference);
  if (prepared?.status !== 'ready') throw new Error('Video path unavailable');
  return {
    directory, path: prepared.path,
    allowOutsideWorkspace: prepared.outsideFileGrant ? 'true' : undefined,
    outsideFileGrant: prepared.outsideFileGrant,
  };
}

async function loadVideo(source: Source, directory: string, signal: AbortSignal): Promise<Blob | string> {
  if (source.kind === 'bytes') return source.load(signal);
  const current = captureRuntimeInstance();
  try {
    const query = await rawFileQuery(source, directory, signal);
    if (!current()) throw new DOMException('Runtime changed', 'AbortError');
    if (runtimeAssetsNeedFetch()) {
      const response = await runtimeFetch('/api/fs/raw', { directory, query, signal });
      const mime = response.headers.get('content-type')?.split(';', 1)[0] ?? '';
      if (!response.ok || !VIDEO_MIME.test(mime)) throw new Error('Video unavailable');
      return await readAssetBlob(response, MAX_MEDIA_BYTES, signal);
    }
    await refreshRuntimeUrlAuthToken(undefined, { signal });
    return getRuntimeUrlResolver().authenticatedAsset('/api/fs/raw', query);
  } catch (error) {
    if (signal.aborted || !current()) throw error;
    return source.load(signal);
  }
}

export function useSessionVideoSource(source: Source, directory: string) {
  const playable = !isVSCodeRuntime();
  const [url, setUrl] = React.useState<string | null | undefined>(playable ? undefined : null);
  const [retry, setRetry] = React.useState<{ source: Source; fromFile: boolean }>();
  const loadedAt = React.useRef(0);
  const resume = React.useRef<{ source: Source; time: number; playing: boolean } | null>(null);
  React.useEffect(() => {
    if (!playable) return;
    const current = captureRuntimeInstance();
    const controller = new AbortController();
    const { signal } = controller;
    let objectUrl: string | undefined;
    setUrl(undefined);
    const loading = retry?.source === source && !retry.fromFile ? source.load(signal) : loadVideo(source, directory, signal);
    void loading.then((loaded) => {
      if (signal.aborted || !current()) return;
      if (loaded instanceof Blob) objectUrl = URL.createObjectURL(loaded);
      loadedAt.current = Date.now();
      setUrl(objectUrl ?? String(loaded));
    }).catch(() => { if (!signal.aborted && current()) setUrl(null); });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [directory, source, playable, retry]);

  const onError = (event: React.SyntheticEvent<HTMLVideoElement>) => {
    if (!url || url.startsWith('blob:')) {
      setUrl(null);
      return;
    }
    const fromFile = Date.now() - loadedAt.current >= RELOAD_AFTER_MS;
    if (fromFile) {
      const { currentTime, paused } = event.currentTarget;
      resume.current = { source, time: currentTime, playing: !paused };
    }
    setRetry({ source, fromFile });
  };
  const onLoadedMetadata = (event: React.SyntheticEvent<HTMLVideoElement>) => {
    const saved = resume.current;
    resume.current = null;
    if (saved?.source !== source) return;
    event.currentTarget.currentTime = saved.time;
    if (saved.playing) void event.currentTarget.play().catch(() => {});
  };
  return { url, onError, onLoadedMetadata };
}

export function useGeneratedVideoSource({ jobID, sessionID, messageID, state, text, path = '' }: VideoNotice, directory: string) {
  return React.useMemo<Source>(() => ({
    kind: 'path', path, sessionId: sessionID, messageId: messageID,
    load: (signal) => readGeneratedVideo(directory, { kind: 'video', jobID, sessionID, messageID, state, text, path }, signal),
  }), [directory, jobID, sessionID, messageID, state, text, path]);
}
