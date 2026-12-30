import { isSameModelRef, toModelRef } from '@/lib/opencode/model';
import type { QueuedMessage } from '@/stores/messageQueueStore';
import type { SendMessageOptions } from '@/sync/session-ui-store';

export function preserveQueuedModelSwitch(
    options: SendMessageOptions,
    queuedMessages: QueuedMessage[],
    shown: { providerID: string; modelID: string; variant?: string | null },
): SendMessageOptions {
    if (!options.keepSessionModel) return options;
    const matches = queuedMessages.some((queued) => (
        queued.sendConfig
        && queued.sendConfig.keepSessionModel !== true
        && isSameModelRef(
            toModelRef({
                providerID: queued.sendConfig.providerID,
                id: queued.sendConfig.modelID,
                variant: queued.sendConfig.variant?.trim() || undefined,
            }),
            toModelRef({
                providerID: shown.providerID,
                id: shown.modelID,
                variant: shown.variant?.trim() || undefined,
            }),
        )
    ));
    if (!matches) return options;
    const { shownModelFallback: _shownModelFallback, ...rest } = options;
    return { ...rest, keepSessionModel: false };
}
