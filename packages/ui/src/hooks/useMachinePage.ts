import React from 'react';

import { loadMachineGuestDocument } from '@/lib/guests/machine-client';
import { useMachineGuest } from '@/lib/guests/machine-store';

type Page = { key: string; html: string } | { key: string; html: null };

export const useMachinePage = (nodeId: string, guestId: string, offline: boolean, isolated: boolean | null) => {
  const guest = useMachineGuest(nodeId, guestId);
  const [page, setPage] = React.useState<Page | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const entry = guest?.entry;
  const key = JSON.stringify([nodeId, guestId, entry, guest?.version, guest?.revision, attempt]);

  React.useEffect(() => {
    if (!entry || !isolated) return;
    const abort = new AbortController();
    loadMachineGuestDocument(nodeId, guestId, entry, abort.signal)
      .then((html) => html, () => null)
      .then((html) => { if (!abort.signal.aborted) setPage({ key, html }); });
    return () => abort.abort();
  }, [entry, guestId, isolated, key, nodeId]);

  const current = page?.key === key ? page : null;
  const failed = current?.html === null;
  const retry = React.useCallback(() => setAttempt((value) => value + 1), []);
  const missedRef = React.useRef(false);
  React.useEffect(() => {
    if (missedRef.current && !offline) retry();
    missedRef.current = failed && offline;
  }, [failed, offline, retry]);

  return { guest, key, html: current?.html ?? null, failed, retry, drop: () => setPage({ key, html: null }) };
};
