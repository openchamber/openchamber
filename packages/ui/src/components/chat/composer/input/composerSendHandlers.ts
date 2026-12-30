import type React from 'react';
import type { SubmitOptions } from './chatInputProps';

type Preparations = Map<string | null, { presetText?: string; draftVisit?: symbol }>;

export type ComposerSendHandlers = {
    preparationsRef: React.RefObject<Preparations>;
    handleSubmitRef: React.RefObject<(options?: SubmitOptions) => Promise<void>>;
    handleQueueMessageRef: React.RefObject<(startedInDraft?: string | null) => Promise<void>>;
};

export const beginPreparation = (preparations: Preparations, key: string | null, presetText?: string, draftVisit?: symbol): () => void => {
    const preparation = { presetText, ...(draftVisit && { draftVisit }) };
    preparations.set(key, preparation);
    return () => {
        if (preparations.get(key) === preparation) preparations.delete(key);
    };
};

export const submitWithDraftVisit = async (options: SubmitOptions | undefined, {
    draftKey, currentVisit, preparations, keepPreset, submit,
}: {
    draftKey: string | null;
    currentVisit: symbol;
    preparations: Preparations;
    keepPreset: (options?: SubmitOptions) => void;
    submit: (options: SubmitOptions | undefined, end: () => void) => Promise<void>;
}): Promise<void> => {
    if (options?.draftVisit !== undefined && options.draftVisit !== currentVisit) return;
    const draftVisit = options?.queuedOnly ? undefined : options?.draftVisit ?? currentVisit;
    if (options?.startedInDraft !== undefined && options.startedInDraft !== draftKey) return;
    const presetText = options?.presetText;
    const key = options?.queuedOnly ? JSON.stringify([draftKey, options.queuedMessageId ?? null]) : draftKey;
    const preparing = preparations.get(key);
    if (preparing) {
        if (preparing.draftVisit === undefined || preparing.draftVisit === draftVisit) {
            return presetText === preparing.presetText ? undefined : keepPreset(options);
        }
        preparations.delete(key);
    }
    const end = beginPreparation(preparations, key, presetText, draftVisit);
    try { await submit(draftVisit ? { ...options, draftVisit } : options, end); } finally { end(); }
};
