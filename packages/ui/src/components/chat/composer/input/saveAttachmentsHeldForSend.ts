import { create } from 'zustand';
import { toast } from '@/components/ui';
import { getChatDraftIdentityKey, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import type { useI18n } from '@/lib/i18n';
import { OpencodeApiError } from '@/lib/opencode/client';
import { captureRuntimeInstance, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { useInputStore } from '@/sync/input-store';

type Upload = { filename: string; loaded: number; size: number; cancel: () => void };
export const useAttachmentUploads = create<ReadonlyMap<string | null, Upload>>(() => new Map());

export const saveAttachmentsHeldForSend = async (
    target: ChatDraftIdentity | null,
    directory: string | undefined,
    sent: readonly AttachedFile[],
    t: ReturnType<typeof useI18n>['t'],
    mediaInputs?: readonly string[],
): Promise<'none' | 'saved' | 'stopped'> => {
    if (!sent.some((file) => file.saveOnSend || file.saveCopyOnSend)) return 'none';
    const isCurrentRuntime = captureRuntimeInstance();
    const draftKey = target ? getChatDraftIdentityKey(target) : useInputStore.getState().attachmentDraftKey;
    if (useAttachmentUploads.getState().has(draftKey)) return 'stopped';
    const controller = new AbortController();
    const cancel = () => controller.abort();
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
        const failed = await useInputStore.getState().saveAttachmentsHeldForSend(target, directory, ids, {
            signal: controller.signal, onProgress, mediaInputs,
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
        unsubscribe();
        const uploads = new Map(useAttachmentUploads.getState());
        uploads.delete(draftKey);
        useAttachmentUploads.setState(uploads, true);
    }
    return useInputStore.getState().attachmentDraftKey === draftKey ? 'saved' : 'stopped';
};
