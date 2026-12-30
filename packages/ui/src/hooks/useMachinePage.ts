import React from 'react';
import { flushSync } from 'react-dom';

import { keptGuestDocument } from '@/lib/guests/frame-url';
import { loadMachineGuestDocument } from '@/lib/guests/machine-client';
import { machineGuestReads, useMachineGuest } from '@/lib/guests/machine-store';
import { getRuntimeKey } from '@/lib/runtime-switch';

type Page = { key: string; html: string } | { key: string; html: null; tookKeyboard?: true };

const keptAs = (nodeId: string, key: string): string => JSON.stringify([machineGuestReads(nodeId), key]);

export const useMachinePage = (nodeId: string, guestId: string, offline: boolean, isolated: boolean | null, blockEntry?: string, surface: 'panel' | 'status' = 'panel') => {
  const guest = useMachineGuest(nodeId, guestId);
  const [attempt, setAttempt] = React.useState(0);
  const entry = guest ? blockEntry ?? (surface === 'status' ? guest.statusEntry : guest.entry) : undefined;
  const key = JSON.stringify([getRuntimeKey(), nodeId, guestId, guest?.storageId, entry, guest?.version, guest?.revision, attempt]);
  const [page, setPage] = React.useState<Page | null>(() => {
    const html = blockEntry && keptGuestDocument(keptAs(nodeId, key));
    return html ? { key, html } : null;
  });
  const current = page?.key === key ? page : null;
  const wanted = current ? undefined : entry;

  React.useEffect(() => {
    if (!wanted || !isolated) return;
    const abort = new AbortController();
    loadMachineGuestDocument(nodeId, guestId, wanted, abort.signal, blockEntry && keptAs(nodeId, key))
      .then((html) => html, () => null)
      .then((html) => { if (!abort.signal.aborted) setPage({ key, html }); });
    return () => abort.abort();
  }, [blockEntry, guestId, isolated, key, nodeId, wanted]);

  const failed = current?.html === null;
  const tookKeyboard = current?.html === null && current.tookKeyboard === true;
  const retry = React.useCallback(() => setAttempt((value) => value + 1), []);
  const missedRef = React.useRef(false);
  React.useEffect(() => {
    if (missedRef.current && !offline) retry();
    missedRef.current = failed && !tookKeyboard && offline;
  }, [failed, offline, retry, tookKeyboard]);

  return {
    guest,
    key,
    html: current?.html ?? null,
    failed,
    tookKeyboard,
    retry,
    drop: () => setPage({ key, html: null }),
    closeForKeyboard: () => flushSync(() => setPage({ key, html: null, tookKeyboard: true })),
  };
};
