import React from 'react';
import { useChatColumnActions } from '@/components/chat/chatColumnSession';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

export function subtaskAgentLabel(agent = 'subagent'): string {
    return agent.charAt(0).toUpperCase() + agent.slice(1);
}

export function useOpenSubtask() {
    const directory = useEffectiveDirectory();
    const column = useChatColumnActions();
    const isVSCode = React.useContext(RuntimeAPIContext)?.runtime.isVSCode;
    return React.useCallback((sessionId: string, label: string, isMobile: boolean) => {
        if (!directory) return;
        if (column.pinned) {
            column.openSession(sessionId, directory);
        } else if (isMobile || isVSCode) {
            useSessionUIStore.getState().setCurrentSession(sessionId, directory);
        } else {
            useUIStore.getState().openContextPanelTab(directory, {
                mode: 'chat', dedupeKey: `session:${sessionId}`, label, sessionTitleFallback: label, readOnly: true,
            });
        }
    }, [column, directory, isVSCode]);
}
