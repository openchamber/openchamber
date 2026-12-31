export declare function excerpt(text: string, limit: number): string;
type AssistRecord = Pick<SessionMessageAssistant, 'id' | 'metadata'> & {
    type: SessionMessagesResponse['data'][number]['type'];
    time?: {
        created?: number;
        completed?: number;
    };
    outcome?: string;
    text?: string;
    model?: SessionMessageAssistant['model'];
    content?: readonly AssistContentPart[];
    snapshot?: SessionMessageAssistant['snapshot'];
    finish?: SessionMessageAssistant['finish'];
    error?: SessionMessageAssistant['error'];
};
export interface PageReader {
    readPage: (options: {
        limit: number;
        cursor: string | undefined;
    }) => Promise<{
        data: readonly AssistRecord[];
        cursor?: SessionMessagesResponse['cursor'];
    }>;
    signal: AbortSignal;
}
export declare function newestContentId(records: SessionMessagesResponse['data'] | undefined): string | null;
export declare function loadAssistContext({ readPage, signal }: PageReader): Promise<AssistContext | null>;
import type { SessionMessageAssistant, SessionMessagesResponse } from '@opencode/client';
import type { AssistContentPart } from './activity.js';
import type { AssistContext } from './contracts.js';
export {};
