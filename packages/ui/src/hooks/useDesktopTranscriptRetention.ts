import { useLayoutEffect, useSyncExternalStore } from 'react';
import { useShownAfter } from '@/hooks/useShownAfter';
import { hasBackgroundWork, useGlobalSessionStatusStore, useSessionTurnActivity } from '@/sync/global-session-status';
import { sessionReadDirectory } from '@/sync/session-read-directory';
import { getChildLinkVersion, subscribeChildLinks } from '@/sync/session-children-window';
import { useSessionDirectory, useSessionStatus } from '@/sync/sync-context';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

const IDLE_TRANSCRIPTS = 3;
const IDLE_GRACE_MS = 5 * 60_000;

export function useDesktopTranscriptRetention({ entryKey, visible, newerEntries, evict }: {
    entryKey: string;
    visible: boolean;
    newerEntries: number;
    evict: (key: string) => void;
}): boolean {
    useSyncExternalStore(subscribeChildLinks, getChildLinkVersion, getChildLinkVersion);
    const activity = useSessionTurnActivity(entryKey);
    const directory = sessionReadDirectory(entryKey, useSessionDirectory(entryKey) ?? null) ?? undefined;
    const status = useSessionStatus(entryKey, directory);
    const sessionRunning = status?.type === 'busy' || status?.type === 'retry';
    const hasLiveLineage = useGlobalSessionStatusStore((state) => hasBackgroundWork(entryKey, state.activeSessionIds));
    useGlobalSessionsStore(() => hasBackgroundWork(entryKey, useGlobalSessionStatusStore.getState().activeSessionIds));
    const idleAndHidden = !visible && !sessionRunning && activity === null && !hasLiveLineage;
    const graceEnded = useShownAfter(idleAndHidden, IDLE_GRACE_MS);
    const released = idleAndHidden && (graceEnded || newerEntries > IDLE_TRANSCRIPTS);
    useLayoutEffect(() => {
        if (released) evict(entryKey);
    }, [entryKey, evict, released]);
    return !released;
}
