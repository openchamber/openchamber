import { z } from 'zod';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { PublicQueuedItem } from '../message-queue/runtime.js';
import type { LeadActionDependencies } from './actions.js';
import type { LeadJournal } from './journal.js';
declare const reply: z.ZodObject<{
    agent: z.ZodString;
    model: z.ZodPipe<z.ZodObject<{
        id: z.ZodString;
        providerID: z.ZodString;
        variant: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>, z.ZodTransform<{
        id: string;
        providerID: string;
        variant?: undefined;
    } | {
        id: string;
        providerID: string;
        variant: string;
    }, {
        id: string;
        providerID: string;
        variant?: string | undefined;
    }>>;
    id: z.ZodString;
    type: z.ZodLiteral<"assistant">;
    finish: z.ZodLiteral<"stop">;
    time: z.ZodObject<{
        created: z.ZodNumber;
        completed: z.ZodNumber;
    }, z.core.$strip>;
    content: z.ZodTuple<[z.ZodObject<{
        type: z.ZodLiteral<"text">;
        text: z.ZodString;
    }, z.core.$strip>], null>;
}, z.core.$strip>;
type Reply = z.infer<typeof reply>;
declare function events(sessionID: string, directory: string, message: Reply): ({
    created: number;
    location: {
        directory: string;
    };
    id: string;
    type: string;
    data: {
        sessionID: string;
        assistantMessageID: string;
        agent: string;
        model: {
            id: string;
            providerID: string;
            variant?: undefined;
        } | {
            id: string;
            providerID: string;
            variant: string;
        };
        started: number;
    };
} | {
    created: number;
    location: {
        directory: string;
    };
    id: string;
    type: string;
    data: {
        sessionID: string;
        assistantMessageID: string;
        ordinal: number;
        text: string;
    };
} | {
    created: number;
    location: {
        directory: string;
    };
    id: string;
    type: string;
    data: {
        sessionID: string;
        assistantMessageID: string;
        finish: string;
    };
})[];
export type ChatReplyEvent = ReturnType<typeof events>[number];
export type QueuedMessages = (owner: string) => Promise<readonly PublicQueuedItem[]>;
export declare const REPLY_PREFIX = "reply:";
export declare function createChatReplies(journal: LeadJournal, client: (directory: string) => SessionClient, update: LeadActionDependencies['updateMetadata'], changed: (owner: string) => void, error: LeadActionDependencies['createError'], broadcast?: (event: ChatReplyEvent, route: {
    directory: string;
}) => void, notify?: (owner: string, id: string, text: string) => void, queued?: QueuedMessages, recovered?: (owner: string, directory: string) => void): {
    publish: (owner: string, directory: string, mark: number, anchor: string, text?: string) => Promise<{
        published: boolean;
        instruction: string;
        messages?: undefined;
        pending?: undefined;
        messageId?: undefined;
    } | {
        pending: boolean;
        instruction: string;
        messages?: undefined;
        published?: undefined;
        messageId?: undefined;
    } | {
        published: boolean;
        messages: {
            id: string;
            text: string;
        }[];
        instruction: string;
        pending?: undefined;
        messageId?: undefined;
    } | {
        messages?: undefined;
        pending: boolean;
        messageId: string;
        instruction: string;
        published?: undefined;
    } | {
        messages?: undefined;
        pending?: undefined;
        instruction?: undefined;
        published: boolean;
        messageId: string;
    }>;
    get: (owner: string, id: string) => {
        agent: string;
        model: {
            id: string;
            providerID: string;
            variant?: undefined;
        } | {
            id: string;
            providerID: string;
            variant: string;
        };
        id: string;
        type: "assistant";
        finish: "stop";
        time: {
            created: number;
            completed: number;
        };
        content: [{
            type: "text";
            text: string;
        }];
    } | undefined;
    has: (owner: string) => boolean;
    page: (owner: string, payload: {
        data: unknown[];
    }, query: {
        order?: unknown;
        cursor?: unknown;
    }) => {
        data: unknown[];
    };
    replay: (owner: string, directory: string) => Promise<boolean>;
    deferIdle: (owner: string, resume: () => void) => boolean;
    cancelIdle: (owner: string) => boolean;
};
export {};
