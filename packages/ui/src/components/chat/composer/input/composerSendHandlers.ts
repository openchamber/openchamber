import type React from 'react';
import type { SubmitOptions } from './chatInputProps';

type Preparations = Map<string | null, { presetText?: string; isCurrentDraft?: () => boolean }>;

export type ComposerSendHandlers = {
    preparationsRef: React.RefObject<Preparations>;
    handleSubmitRef: React.RefObject<(options?: SubmitOptions) => Promise<void>>;
    handleQueueMessageRef: React.RefObject<(startedInDraft?: string | null, panelAsked?: boolean) => Promise<void>>;
};

export const beginPreparation = (preparations: Preparations, key: string | null, presetText?: string, isCurrentDraft?: () => boolean): () => void => {
    const preparation = { presetText, isCurrentDraft };
    preparations.set(key, preparation);
    return () => {
        if (preparations.get(key) === preparation) preparations.delete(key);
    };
};
