import type { SpaceSendModel } from '@/lib/spaces/space-send';
import type { PendingQueueItem, QueuedMessageSendConfig } from '@/stores/messageQueueStore';
export interface ChatInputProps {
    onOpenSettings?: () => void;
    scrollToBottom?: () => void;
    active?: boolean;
    draftPresentationExiting?: boolean;
}

export type SubmitOptions = {
    queuedOnly?: boolean;
    spaceSendModel?: SpaceSendModel;
    queuedMessageId?: string;
    pendingQueueItem?: PendingQueueItem & { sendConfig?: QueuedMessageSendConfig };
    delivery?: 'steer';
    presetText?: string;
    onDispatched?: (settled: Promise<void>) => void;
    startedInDraft?: string | null;
    draftVisit?: symbol;
    composerTextAtStart?: string;
    panelAsked?: boolean;
};
