import { getChatDraftIdentityKey, isNewSessionDraftIdentity, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { isSameUpstream, locationOf } from '@/lib/locations/location';
import { isAbsoluteFilePath } from '@/lib/path-utils';
import { normalizePath } from '@/lib/pathNormalization';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { checkoutHoldsDirectory } from '@/lib/worktrees/worktreePaths';
import { useProjectsStore } from '@/stores/useProjectsStore';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore, type NewSessionDraftState } from '@/sync/session-ui-store';
import { NEW_CHAT_DRAFT_DIRECTORY, resolveChatDraftIdentity, resolveWorkDraftComposerKey } from './composerDraftIdentity';

export const heldVideo = (file: AttachedFile) => Boolean((file.saveOnSend || file.saveCopyOnSend) && file.mimeType.startsWith('video/'));

export const draftFolder = (draft: NewSessionDraftState) => draft.target === 'chat'
    ? draft.preparedChatDirectory : draft.bootstrapPendingDirectory ?? draft.directoryOverride;

function matchesWorktreeStart(draft: NewSessionDraftState, live: NewSessionDraftState) {
    const start = draft.worktreeStartDirectory;
    const current = live.worktreeStartDirectory;
    if (!start || !current) return !start && !current;
    const { worktreeRoot: root, directory } = start;
    return draft.target === 'project' && !!directory && current.directory === directory && current.worktreeRoot === root
        && draft.directoryOverride === root && live.directoryOverride === root && draftFolder(draft) === root && draftFolder(live) === root
        && isAbsoluteFilePath(root) && normalizePath(directory) === directory && !/(?:^|\/)\.\.?(?:\/|$)/.test(directory)
        && checkoutHoldsDirectory(root, directory) && isSameUpstream(root, directory);
}

export function matchesVideoDraft(draft: NewSessionDraftState, directory: string | undefined) {
    const live = useSessionUIStore.getState().newSessionDraft;
    return draft.open && live.open && live.draftId === draft.draftId && live.target === draft.target
        && live.selectedProjectId === draft.selectedProjectId && live.workDraftId === draft.workDraftId
        && !live.pendingWorktreeRequestId && !draft.pendingWorktreeRequestId
        && matchesWorktreeStart(draft, live)
        && (directory ? (live.worktreeStartDirectory?.directory ?? draftFolder(live)) === directory : draft.target === 'chat' && !draft.preparedChatDirectory);
}

export function worktreeVideoIntakeChanged(draft: NewSessionDraftState, target: ChatDraftIdentity | null) {
    const start = draft.worktreeStartDirectory;
    if (!start && !useSessionUIStore.getState().newSessionDraft.worktreeStartDirectory) return false;
    return !matchesVideoDraft(draft, start?.directory ?? undefined)
        && useInputStore.getState().getAttachedFiles(target).some(heldVideo);
}

export function currentVideoFiles(videos: readonly AttachedFile[], draftKey: string | null) {
    const input = useInputStore.getState();
    return input.attachmentDraftKey === draftKey && videos.every(clip => {
        const matches = input.attachedFiles.filter(file => file.id === clip.id);
        return matches.length === 1 && matches[0].file === clip.file;
    });
}

export function videoDestinationMatches(target: ChatDraftIdentity | null, directory: string | undefined,
    draft: NewSessionDraftState | undefined, parallel: boolean, pendingBtwParent?: string) {
    if (!directory) return false;
    const start = draft?.worktreeStartDirectory;
    if (parallel) {
        if (target || !draft || draft.target !== 'project') return false;
        const folder = draftFolder(draft);
        if (start) {
            const { activeProjectId, projects } = useProjectsStore.getState();
            if (!activeProjectId || activeProjectId !== draft.selectedProjectId || !isSameUpstream(start.worktreeRoot, directory)
                || projects.find(project => project.id === activeProjectId)?.path !== directory) return false;
        }
        const owner = resolveChatDraftIdentity(null);
        return !!folder && matchesVideoDraft(draft, start?.directory ?? folder)
            && !!owner && isNewSessionDraftIdentity(owner) && owner.directory === folder
            && getChatDraftIdentityKey(owner) === useInputStore.getState().attachmentDraftKey;
    }
    if (!target) return !draft;
    if (target.runtimeKey !== getRuntimeKey() || getChatDraftIdentityKey(target) !== useInputStore.getState().attachmentDraftKey) return false;
    if (draft) {
        if (target.sessionId !== resolveWorkDraftComposerKey(draft) || !matchesVideoDraft(draft, directory)) return false;
        if (draft.target === 'chat') {
            if (target.directory !== NEW_CHAT_DRAFT_DIRECTORY || !isAbsoluteFilePath(directory) || locationOf(directory).kind !== 'local') return false;
        } else if (target.directory !== (start?.worktreeRoot ?? directory)) return false;
    } else {
        if (!target.sessionId || isNewSessionDraftIdentity(target) || target.directory !== directory) return false;
        return useSessionUIStore.getState().getDirectoryForSession(pendingBtwParent ?? target.sessionId) === directory;
    }
    return true;
}
