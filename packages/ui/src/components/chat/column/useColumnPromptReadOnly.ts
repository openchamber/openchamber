import React from 'react';
import { shallow } from 'zustand/shallow';
import { useShallow } from 'zustand/react/shallow';
import { useUIStore } from '@/stores/useUIStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import type { Session } from '@/lib/opencode/model';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { isSessionDirectoryAdmitted } from '@/sync/session-admission-rule';
import { useSelectedNestedSessionFolder } from '@/sync/session-admission';
import { useSessionsAwaitingDeleteStore } from '@/sync/session-optimistic-edits';
import { useSessionSelector } from '@/sync/sync-context';
import { ensureSpaceArchives, useSpaceArchiveOf } from '@/lib/spaces/space-archives';
import { movedToOf } from '@/lib/locations/machine-work-api';
import { useWatchedFolderGone } from '@/lib/locations/folderPresence';
import { resolveChatPromptReadOnly } from '../chatPromptReadOnly';
import { useEndMessageSelectionOnLeave } from '@/hooks/useMessageSelectionLifetime';
import { useMessageSelecting } from '@/stores/useMessageSelectionStore';

const selectPromptSession = (session: Session | undefined) => session && ({
    metadata: session.metadata,
    parentID: session.parentID,
    directory: resolveGlobalSessionDirectory(session),
});

export const usePromptSession = (sessionId: string | null, directory: string | undefined) => {
    const listed = useGlobalSessionsStore(useShallow((state) =>
        selectPromptSession(sessionId ? state.entityById.get(sessionId) : undefined)));
    const live = useSessionSelector(sessionId, directory, selectPromptSession, shallow);
    return live ?? listed;
};

export const useSessionAwaitsDelete = (sessionId: string | null): boolean =>
    useSessionsAwaitingDeleteStore((state) => sessionId !== null && state.ids.has(sessionId));

export const useSessionPromptReadOnly = ({
    currentSessionId,
    effectiveSessionDirectory,
    readOnly,
}: {
    currentSessionId: string | null;
    effectiveSessionDirectory: string | undefined;
    readOnly: boolean;
}) => {
    const allowPromptingSubagentSessions = useUIStore((state) => state.allowPromptingSubagentSessions);
    const currentSession = usePromptSession(currentSessionId, effectiveSessionDirectory);
    React.useEffect(() => {
        ensureSpaceArchives();
    }, []);
    const spaceArchive = useSpaceArchiveOf(currentSessionId ? effectiveSessionDirectory : null);
    const projects = useProjectsStore((state) => state.projects);
    const worktrees = useSessionUIStore((state) => state.availableWorktreesByProject);
    const ownDirectory = currentSession?.directory ?? null;
    const selectedNestedFolder = useSelectedNestedSessionFolder(currentSessionId, ownDirectory);
    const movedTo = movedToOf(currentSession?.metadata, currentSessionId);
    const folderGone = useWatchedFolderGone(currentSessionId ? ownDirectory : null);
    const awaitsDelete = useSessionAwaitsDelete(currentSessionId);
    const promptReadOnly = awaitsDelete || spaceArchive !== null || movedTo !== null || resolveChatPromptReadOnly(
        currentSession,
        allowPromptingSubagentSessions,
        readOnly,
        !ownDirectory || selectedNestedFolder || (isSessionDirectoryAdmitted(ownDirectory, projects, worktrees) && !folderGone),
    );
    return { spaceArchive, promptReadOnly };
};

export const useColumnPromptReadOnly = (options: Parameters<typeof useSessionPromptReadOnly>[0]) => {
    const access = useSessionPromptReadOnly(options);
    const messageSelectionActive = useMessageSelecting(options.currentSessionId);
    useEndMessageSelectionOnLeave(options.currentSessionId);
    return { ...access, messageSelectionActive };
};
