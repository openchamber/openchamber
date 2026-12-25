import { useLayoutEffect, useSyncExternalStore } from 'react';
import { hasBackgroundWork, useGlobalSessionStatusStore, useSessionTurnActivity } from '@/sync/global-session-status';
import { sessionReadDirectory } from '@/sync/session-read-directory';
import { getChildLinkVersion, subscribeChildLinks } from '@/sync/session-children-window';
import { useSessionDirectory, useSessionStatus } from '@/sync/sync-context';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

export function useDesktopTranscriptRetention(entryKey: string, visible: boolean, evict: (key: string) => void): boolean {
    useSyncExternalStore(subscribeChildLinks, getChildLinkVersion, getChildLinkVersion);
    const activity = useSessionTurnActivity(entryKey);
    const directory = sessionReadDirectory(entryKey, useSessionDirectory(entryKey) ?? null) ?? undefined;
    const status = useSessionStatus(entryKey, directory);
    const sessionRunning = status?.type === 'busy' || status?.type === 'retry';
    const hasLiveLineage = useGlobalSessionStatusStore((state) => hasBackgroundWork(entryKey, state.activeSessionIds));
    useGlobalSessionsStore(() => hasBackgroundWork(entryKey, useGlobalSessionStatusStore.getState().activeSessionIds));
    const idleAndHidden = !visible && !sessionRunning && activity === null && !hasLiveLineage;
    useLayoutEffect(() => {
        if (idleAndHidden) evict(entryKey);
    }, [entryKey, evict, idleAndHidden]);
    return !idleAndHidden;
}
