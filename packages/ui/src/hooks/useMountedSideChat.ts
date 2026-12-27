import React from 'react';
import { useSpaceDirectoryStopped } from '@/lib/spaces/spaces-store';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { cancelWhenLayoutSettled, runWhenLayoutSettled } from '@/lib/layoutAnimation';
import { afterDelay } from '@/lib/timing/afterDelay';
import { onIdle } from '@/lib/timing/onIdle';

const LOAD_AFTER_MS = 1_500;
const IDLE_TIMEOUT_MS = 5_000;

type SideChat = {
  sessionId: string | null;
  directory: string | null;
  unreadReply: number | null;
  isOpen: boolean;
  released: boolean;
  shownElsewhere: boolean;
  load: (sessionId: string, directory: string) => Promise<void>;
};

export const useMountedSideChat = ({ sessionId, directory, unreadReply, isOpen, released, shownElsewhere, load }: SideChat): boolean => {
  const unreachable = useSpaceDirectoryStopped(directory) || nodeIdOfLocation(directory) !== null;
  const chat = sessionId && directory ? JSON.stringify([directory, sessionId]) : null;
  const visit = chat && JSON.stringify([chat, unreadReply]);
  const [kept, setKept] = React.useState<string | null>(null);
  const [prepared, setPrepared] = React.useState<string | null>(null);
  const keeps = isOpen || (kept === chat && !released && !shownElsewhere) ? chat : null;
  const mayPrepare = visit !== null && keeps === null && !shownElsewhere;
  const ready = mayPrepare && prepared === visit;
  if (kept !== keeps) setKept(keeps);
  if (prepared !== null && !ready) setPrepared(null);
  const waiting = mayPrepare && !ready && !unreachable;
  React.useEffect(() => {
    if (!waiting || !sessionId || !directory) return;
    let cancelled = false;
    let cancelIdle: (() => void) | null = null;
    const build = () => React.startTransition(() => setPrepared(visit));
    const buildWhenQuiet = () => {
      if (!cancelled) cancelIdle = onIdle(() => runWhenLayoutSettled(build), IDLE_TIMEOUT_MS, 1);
    };
    const cancelLoad = afterDelay(LOAD_AFTER_MS, () => { void load(sessionId, directory).then(buildWhenQuiet, () => undefined); });
    return () => {
      cancelled = true;
      cancelLoad();
      cancelIdle?.();
      cancelWhenLayoutSettled(build);
    };
  }, [directory, load, sessionId, visit, waiting]);
  return keeps !== null || ready;
};
