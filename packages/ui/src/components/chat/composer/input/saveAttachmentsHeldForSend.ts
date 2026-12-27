import { create } from 'zustand';
import { toast } from '@/components/ui';
import { btwPendingComposerKey } from '@/lib/btw';
import { getChatDraftIdentityKey, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import type { useI18n } from '@/lib/i18n';
import { OpencodeApiError } from '@/lib/opencode/client';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { useAuthSessionStore } from '@/lib/runtime-auth-expiry';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore, type NewSessionDraftState } from '@/sync/session-ui-store';
import { currentVideoFiles, draftFolder, heldVideo, matchesVideoDraft, videoDestinationMatches } from './videoSubmission';
import type { useComposerSessionScope } from './useComposerSessionScope';
import type { ComposerText } from '../state/composerText';

type Upload = { filename: string; loaded: number; size: number; cancel: () => void };
export const useAttachmentUploads = create<ReadonlyMap<string | null, Upload>>(() => new Map());

type FileScope = Pick<ReturnType<typeof useComposerSessionScope>,
    'newSessionDraftOpen' | 'newSessionDraft' | 'isBtwActive' | 'btwDirectory' | 'currentSessionId' | 'currentSessionDirectoryForSync' | 'currentDirectory' | 'chatDraftIdentity'>;

type Preparation = {
    isCurrentDraft?: () => boolean;
    prepared?: (files: AttachedFile[], directory?: string) => void;
    modeSignal?: AbortSignal;
    draft?: NewSessionDraftState; parallelCurrent?: () => boolean; pendingBtwParent?: string;
};

export async function saveComposerAttachments(
    scope: FileScope, queueDirectory: string | undefined, sent: readonly AttachedFile[],
    t: ReturnType<typeof useI18n>['t'], mediaInputs: readonly string[] | undefined, composerText: ComposerText, preparation: Preparation = {},
) {
    const { newSessionDraftOpen, newSessionDraft, isBtwActive, btwDirectory, currentSessionId, currentSessionDirectoryForSync, currentDirectory } = scope;
    const draft = newSessionDraftOpen && !isBtwActive ? newSessionDraft : undefined;
    let draftDirectory = draft && draftFolder(draft);
    if (preparation.isCurrentDraft?.() === false) return 'stopped';
    const videos = sent.filter(heldVideo);
    if (videos.length && (!scope.chatDraftIdentity || (!draft && !isBtwActive && scope.chatDraftIdentity.sessionId !== currentSessionId))) return 'stopped';
    if (videos.length && draft?.worktreeStartDirectory) {
        if (!draft.worktreeStartDirectory.directory) return 'stopped';
        draftDirectory = draft.worktreeStartDirectory.directory;
    }
    if (draft && !draftDirectory && videos.length) {
        if (draft.target !== 'chat') {
            toast.info(t('chat.chatInput.chooseProject'));
            return 'stopped';
        }
        const target = scope.chatDraftIdentity;
        if (!target || target.runtimeKey !== getRuntimeKey() || !matchesVideoDraft(draft, undefined)
            || preparation.modeSignal?.aborted || useAuthSessionStore.getState().state !== 'ok') return 'stopped';
        const key = getChatDraftIdentityKey(target);
        if (useAttachmentUploads.getState().has(key) || !currentVideoFiles(videos, key)) return 'stopped';
        const current = captureRuntimeInstance();
        let cancelled = false;
        const cancel = () => { cancelled = true; };
        const stop = [composerText.subscribe(cancel), useAuthSessionStore.subscribe(cancel),
            useAttachmentUploads.subscribe(uploads => { if (uploads.has(key)) cancel(); }),
            useInputStore.subscribe(input => { if (input.attachmentDraftKey !== key) cancel(); }),
            useSessionUIStore.subscribe(() => { if (!matchesVideoDraft(draft, undefined)) cancel(); })];
        try {
            draftDirectory = await useSessionUIStore.getState().prepareChatDraftDirectory().catch(() => null);
        } finally {
            stop.forEach(unsubscribe => unsubscribe());
        }
        if (cancelled || !current() || preparation.isCurrentDraft?.() === false || preparation.modeSignal?.aborted) return 'stopped';
        if (!draftDirectory) {
            toast.error(t('chat.chatInput.toast.fileSaveFailed', { files: videos.map(file => file.filename).join(', ') }));
            return 'stopped';
        }
    }
    const sessionDirectory = (isBtwActive ? btwDirectory : queueDirectory) ?? currentSessionDirectoryForSync;
    const directory = (draft ? draftDirectory : sessionDirectory) ?? (videos.length ? undefined : currentDirectory);
    const pendingBtwParent = isBtwActive && currentSessionId && scope.chatDraftIdentity?.sessionId === btwPendingComposerKey(currentSessionId)
        ? currentSessionId : undefined;
    return saveAttachmentsHeldForSend(scope.chatDraftIdentity, directory ?? undefined, sent, t, mediaInputs, 'normal', composerText, { ...preparation, draft, pendingBtwParent });
}

export const saveAttachmentsHeldForSend = async (
    target: ChatDraftIdentity | null,
    directory: string | undefined,
    sent: readonly AttachedFile[],
    t: ReturnType<typeof useI18n>['t'],
    mediaInputs?: readonly string[],
    inputMode: 'normal' | 'shell' = 'normal',
    composerText?: ComposerText,
    { modeSignal, draft: sourceDraft, isCurrentDraft, prepared, parallelCurrent, pendingBtwParent }: Preparation = {},
): Promise<'none' | 'saved' | 'stopped'> => {
    if (inputMode === 'shell') return 'none';
    const input = useInputStore.getState();
    const draft = sourceDraft ?? (parallelCurrent ? useSessionUIStore.getState().newSessionDraft : undefined);
    const draftKey = target ? getChatDraftIdentityKey(target) : input.attachmentDraftKey;
    if (modeSignal?.aborted || useAttachmentUploads.getState().has(draftKey)) return 'stopped';
    const videos = sent.filter(heldVideo);
    const isCurrentRuntime = captureRuntimeInstance();
    const destinationCurrent = () => isCurrentRuntime() && isCurrentDraft?.() !== false && useAuthSessionStore.getState().state === 'ok'
        && parallelCurrent?.() !== false && videoDestinationMatches(target, directory, draft, Boolean(parallelCurrent), pendingBtwParent);
    if (videos.length) {
        if (!directory || !destinationCurrent() || !currentVideoFiles(videos, draftKey)) return 'stopped';
    }
    if (!sent.some(file => file.saveOnSend || file.saveCopyOnSend)) return 'none';
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const isSendCurrent = () => isCurrentDraft?.() !== false && (!videos.length || (destinationCurrent() && currentVideoFiles(videos, draftKey)));
    const checkScope = () => { if (videos.length ? !destinationCurrent() : isCurrentDraft?.() === false) cancel(); };
    const unsubscribeSession = videos.length || isCurrentDraft ? useSessionUIStore.subscribe(checkScope) : undefined;
    const unsubscribeProject = videos.length && parallelCurrent && draft?.worktreeStartDirectory ? useProjectsStore.subscribe(checkScope) : undefined;
    const unsubscribeAuth = videos.length ? useAuthSessionStore.subscribe(checkScope) : undefined;
    const preparingVideo = videos.length > 0;
    const unsubscribeText = preparingVideo ? composerText?.subscribe(cancel) : undefined;
    const unsubscribeDraft = videos.length ? useInputStore.subscribe(({ attachmentDraftKey }) => {
        if (attachmentDraftKey !== draftKey) cancel();
    }) : undefined;
    const unsubscribe = subscribeRuntimeEndpointWillChange(({ previousRuntimeKey, runtimeKey }) => {
        if (previousRuntimeKey !== runtimeKey) cancel();
    });
    const onProgress = ({ filename, size }: AttachedFile, loaded: number) => {
        const uploads = useAttachmentUploads.getState();
        const current = uploads.get(draftKey);
        if (current?.filename === filename && loaded < size && loaded - current.loaded < size / 100) return;
        useAttachmentUploads.setState(new Map(uploads).set(draftKey, { filename, loaded, size, cancel }), true);
    };
    const ids = new Set(sent.map((file) => file.id));
    try {
        if (controller.signal.aborted || modeSignal?.aborted || !isCurrentRuntime() || !isSendCurrent()) return 'stopped';
        const failed = await useInputStore.getState().saveAttachmentsHeldForSend(target, directory, ids, {
            signal: controller.signal, onProgress, mediaInputs, modeSignal,
            prepared: prepared && (files => prepared(files, directory)),
            isSendCurrent: () => {
                if (!isSendCurrent()) cancel();
                return !controller.signal.aborted;
            },
        });
        if (controller.signal.aborted || !isCurrentRuntime()) return 'stopped';
        if (failed.length > 0) {
            toast.error(t('chat.chatInput.toast.fileSaveFailed', { files: failed.join(', ') }));
            return 'stopped';
        }
    } catch (error) {
        if (!controller.signal.aborted && isCurrentRuntime()) {
            if (error instanceof OpencodeApiError && error.status === 413) toast.error(t('chat.chatInput.toast.uploadLimit'));
            else toast.error(t('chat.chatInput.toast.fileSaveFailed', { files: sent.map((file) => file.filename).join(', ') }));
        }
        return 'stopped';
    } finally {
        unsubscribeText?.();
        unsubscribeDraft?.();
        unsubscribeSession?.();
        unsubscribeProject?.();
        unsubscribeAuth?.();
        unsubscribe();
        const uploads = new Map(useAttachmentUploads.getState());
        if (uploads.get(draftKey)?.cancel === cancel) {
            uploads.delete(draftKey);
            useAttachmentUploads.setState(uploads, true);
        }
    }
    return !modeSignal?.aborted && useInputStore.getState().attachmentDraftKey === draftKey ? 'saved' : 'stopped';
};
