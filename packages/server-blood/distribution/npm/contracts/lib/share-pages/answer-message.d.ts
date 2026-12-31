import type { JsonValue } from './contracts.js';
import type { ShareGroup } from './store.js';
type ShareRecipient = ShareGroup['recipients'][number];
export declare const readAnswer: (value: JsonValue) => {
    summary: string;
    data: {} | null;
    submittedAt: number | null;
};
export declare const buildShareAnswerText: (group: ShareGroup, recipient: ShareRecipient) => string;
export declare const buildShareAnswerMessage: (group: ShareGroup, recipient: ShareRecipient, source: string) => {
    text: string;
    description: string;
    metadata: {
        source: string;
        callId: string;
        recipientId: string;
        label: string;
        title: string;
    };
    delivery: 'steer';
    resume: boolean;
};
export {};
