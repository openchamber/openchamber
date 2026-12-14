import { useMemo, useSyncExternalStore } from 'react';
import { useChatSurfaceMode } from '../../../useChatSurfaceMode';
import { useUIStore } from '@/stores/useUIStore';
import type { Session } from '@/lib/opencode/model';
import { aggregateLiveSessions } from '@/sync/live-aggregate';
import { useSyncRuntime } from '@/sync/sync-context';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { openSessionLink } from '@/lib/router/openSessionFromRoute';
import { useHasPairedMachines } from '@/hooks/useMachines';

export function useNoticeEnvironment() {
    const { childStores } = useSyncRuntime();
    const source = useMemo(() => {
        let previous: Session[] | undefined;
        let byId = new Map<string, { title: string; created: number; agent?: string }>();
        return {
            subscribe: (notify: () => void) => childStores.subscribeAllSelected((state) => state.session, notify),
            snapshot: () => {
                const sessions = aggregateLiveSessions([...childStores.children.values()].map((store) => store.getState()));
                if (previous === sessions) return byId;
                previous = sessions;
                if (byId.size === sessions.length && sessions.every(({ id, title, time, agent }) => {
                    const last = byId.get(id);
                    return last?.title === title && last.created === time.created && last.agent === agent;
                })) return byId;
                byId = new Map(sessions.map(({ id, title, time, agent }) => [id, { title, created: time.created, agent }]));
                return byId;
            },
        };
    }, [childStores]);
    const byId = useSyncExternalStore(source.subscribe, source.snapshot, source.snapshot);
    const surface = useChatSurfaceMode();
    const mobile = useUIStore((state) => state.isMobile);
    const hasPairedMachines = useHasPairedMachines();
    return useMemo(() => ({
        session: (id: string) => byId.get(id), surface, mobile, hasPairedMachines,
        open: (id: string) => { void openSessionLink(id, null); },
        revert: (session: string, message: string) => { void useSessionUIStore.getState().revertToMessage(session, message).catch(() => undefined); },
        fork: (session: string, message: string) => { void useSessionUIStore.getState().forkFromMessage(session, message); },
    }), [byId, surface, mobile, hasPairedMachines]);
}

export type NoticeEnvironment = ReturnType<typeof useNoticeEnvironment>;
