import React from 'react';
import { runBackgroundNetworkTask } from '@/lib/background-network';
import { readSessionImages, type SessionImage } from '@/lib/opencode/session-images';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { sessionEvents } from '@/lib/sessionEvents';
import { afterDelay } from '@/lib/timing/afterDelay';
import { subscribeServerConnect } from '@/sync/server-connect';

const emptyImages: SessionImage[] = [];
const empty = { count: 0, images: emptyImages, failed: false };

export function useSessionImages(sessionId: string | null, directory: string | null, visible: boolean, contextOpen: boolean, revert?: string) {
  const runtime = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  const owner = `${runtime}\0${directory}\0${sessionId}`;
  const [opened, setOpened] = React.useState<string | null>(null);
  const expanded = opened === owner && contextOpen && visible;
  const [result, setResult] = React.useState({ owner, ...empty });
  if (opened && !expanded) setOpened(null);
  const [retry, refresh] = React.useReducer((n: number) => n + 1, 0);

  React.useEffect(() => {
    if (!visible || !sessionId || !directory) return;
    let controller: AbortController | undefined;
    let cancel: (() => void) | undefined;
    const read = () => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      void runBackgroundNetworkTask(() => readSessionImages(directory, sessionId, expanded, signal)).then((page) => {
        if (!signal.aborted && page) setResult({ owner, ...page, failed: false });
      }, () => {
        if (!signal.aborted) setResult((old) => old.owner === owner ? { ...old, failed: true } : old);
      });
    };
    const schedule = () => {
      cancel?.();
      cancel = afterDelay(100, read);
    };
    const unsubscribe = sessionEvents.onImagesChanged((id) => { if (id === sessionId) schedule(); });
    const disconnect = subscribeServerConnect(schedule);
    read();
    return () => {
      controller?.abort();
      cancel?.();
      unsubscribe();
      disconnect();
    };
  }, [owner, directory, sessionId, visible, expanded, revert, retry]);
  return { ...(result.owner === owner ? result : empty), owner, expanded, refresh, toggle: () => setOpened(expanded ? null : owner) };
}

export function useSessionImagePreview(load: (signal: AbortSignal) => Promise<Blob>) {
  const [bytes, setBytes] = React.useState<Blob | null>();
  React.useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void runBackgroundNetworkTask(() => load(signal)).then((blob) => {
      if (!signal.aborted && blob) setBytes(blob);
    }, () => { if (!signal.aborted) setBytes(null); });
    return () => controller.abort();
  }, [load]);
  return bytes;
}
