import type React from 'react';
import type { SubmitOptions } from './chatInputProps';

type Preparations = Map<string | null, { presetText?: string }>;

export type ComposerSendHandlers = {
    preparationsRef: React.RefObject<Preparations>;
    handleSubmitRef: React.RefObject<(options?: SubmitOptions) => Promise<void>>;
    handleQueueMessageRef: React.RefObject<(startedInDraft?: string | null, presetText?: string) => Promise<void>>;
};

export const beginPreparation = (preparations: Preparations, key: string | null, presetText?: string): () => void => {
    const preparation = { presetText };
    preparations.set(key, preparation);
    return () => {
        if (preparations.get(key) === preparation) preparations.delete(key);
    };
};
